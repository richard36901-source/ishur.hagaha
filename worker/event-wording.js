/* ============================================================================
   ishur.io · event-wording.js · the event's own wording, for every guest message that can carry one
   (Richard 22/12/2026: "it must be possible to change the wording of ALL messages, reminders too, and clients
   must be able to change wordings")
   ----------------------------------------------------------------------------
   One mechanism, the same one the first invitation has had since 21/10 ("נוסח אישי", customtmpl:<token>):
   the client (or the team) writes the message word for word, it becomes the event's own Meta template with the
   house footer and the house answer buttons, Meta reviews it, and it is used only once Meta APPROVED it.
   Until then, on a refusal, or when Meta refuses the template at send time, the house wording goes out.
   Nothing here sends a message to anybody.

   Kinds this file owns (KV evword:<token>:<kind>):
     reminder  the reminder waves (2 and 4)          UTILITY, the base's answer buttons
     extra     the paid extra send (wave 3)          UTILITY, the base's answer buttons
     thanks    the thank-you the day after           the base's category; OUR promo line is always added under
                                                     the client's text and the site button stays (11/12 rule)
   Kinds that keep their own older record and are only listed by the route:
     invite    customtmpl:<token>  (/api/custom-template, index.js)
     std       stdtmpl:<token>     (/api/admin/std-text, std-staff.js: the send HOLDS until Meta approves — 07/12)
   Not covered: the day-before and event-day messages (eventday.js). They are ~40 house templates chosen per guest
   (table number, navigation and gift link buttons, Sunday wording, image twins); a fixed text cannot carry a
   guest's table number, so one own wording cannot replace them.

   Record: { kind, n, name, base, text, body, footer, buttons, category, want, status, id, reason, at, checked,
             by, hist: [{ name, id, h, base, status, deleted }] }
     status  PENDING | APPROVED | REJECTED | FAILED | REPLACED (dropped: back to the house wording)
     n       how many templates this event created for this kind, ever. The cap is on this number, which lives
             in the record: KV list() lags its own writes and is never used to count (cloudflare-kv-list-lag).
     hist    the templates this record replaced. The same text on the same base is pointed at again instead of
             creating a new template; replaced ones are what cleanup() may delete at Meta.

   The rule for every kind (pick): the own template is sent only when it is APPROVED, Meta kept the category it
   was submitted with, and the engine would otherwise send exactly the house template it was copied from (`base`).
   A changed house template, a chosen style, a yes/no twin that appeared later → the house wording.

   Cut-off (the rule the board already states for "נוסח": "עד 06:00 בבוקר של יום השליחה"): a wording can be
   changed until 06:00 Israel time on the day of the next send of its kind; after that the send is locked.
   Meta usually answers within an hour and may take 24, so the screens recommend 25 hours ahead (CT_HOURS in
   dashboard.html), exactly as the invitation does.

   §1 pure (test/event-wording.test.mjs) · §2 KV + Meta · §3 route
   ========================================================================== */

/* ── §1 pure ──────────────────────────────────────────────────────────────── */

export const WABA = '1378764257421712';
export const HOUSE_FOOTER = 'נשלח ע"י ishur.io · הגיע בטעות? השיבו "טעות"';
/* 11/12 Richard: every guest thank-you carries our line and the site link. The client's text never replaces it. */
export const PROMO_LINE = 'יש לכם אירוע בקרוב? אישורי ההגעה האלה יכולים להיות גם שלכם 🎉';
export const MAX_SUBMITS = 5;        /* templates one event may create for one kind, ever */
export const MAX_DAY = 30;           /* templates this file may create in one day, all events together */
export const RATE_PER_DAY = 6;       /* submissions per event and kind in a day (the invitation's own limit) */
export const RETIRE_DAYS = 30;       /* cleanup: an event's template may be deleted this long after the event */

export const KINDS = {
  reminder: { waves: [2, 4], label: 'תזכורת', send_keys: ['reminder', 'reminder2'], category: 'UTILITY', min: 20, max: 900 },
  extra: { waves: [3], label: 'תזכורת נוספת', send_keys: ['extra'], category: 'UTILITY', min: 20, max: 900 },
  thanks: { waves: [], label: 'הודעת תודה', send_keys: ['day_after'], category: '', min: 10, max: 700, promo: true },
};
export const isKind = k => Object.prototype.hasOwnProperty.call(KINDS, String(k || ''));
export const kindOfWave = w => (Number(w) === 2 || Number(w) === 4 ? 'reminder' : Number(w) === 3 ? 'extra' : '');
export const KEY = (token, kind) => `evword:${token}:${kind}`;

const tok8 = token => String(token).slice(0, 8).replace(/-/g, '');
/* reminder and extra stay in the family of the client's own invitation (ishur_c_<8>_<n>): no guest name in the text
   (guest-name.js), counted by its wave (template-stats.js, send-board.js). The hundreds keep the three counters apart:
   the invitation counts 1.., the reminder 201.., the extra send 301... The thank-you stays in the thank-you family. */
export function nameFor(token, kind, n) {
  if (kind === 'thanks') return `ishur_toda_orach_ev_${tok8(token)}_${n}`;
  return `ishur_c_${tok8(token)}_${(kind === 'extra' ? 300 : 200) + Number(n)}`;
}
export const OWN_RE = /^(ishur_c_[0-9a-f]{8}_[23]\d\d|ishur_toda_orach_ev_[0-9a-f]{8}_\d+)$/;
/* Meta's template-level refusals at send time (132000 mismatch, 132001 missing, 132015 paused, 132016 disabled …) */
export const isTemplateError = e => /\b1320\d\d\b/.test(String(e || ''));

/* a small, stable fingerprint of a text (reuse of a replaced template; never a secret) */
export function hashOf(s) { let h = 5381; const t = String(s || ''); for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) >>> 0; return h.toString(36); }

const PROMO_RE = /מבצע|הנחה|הנחות|קופון|קוד קופון|מחיר מיוחד|חינם|בחינם|למכירה|לרכישה|קנו עכשיו|הזמינו עכשיו|sale\b|discount|coupon|% ?off/i;
const ABUSE_RE = /זונה|שרמוט|מניאק|בן זונה|כוס ?אמא|לך תזדיין|תזדיינ|מטומטם|אידיוט|fuck|shit|bitch/i;
const LINK_RE = /https?:\/\/|www\.|\b[a-z0-9-]+\.(com|co\.il|io|net|org|me|ly|app)\b/i;

/* The client's words as they go into the template body. Blank lines between paragraphs are kept (one at most),
   spaces are tidied, nothing else is touched. → { text } or { error } */
export function cleanWording(input, kind = 'reminder') {
  const K = KINDS[kind] || KINDS.reminder;
  const text = String(input ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, ' ').split('\n').map(l => l.replace(/ {2,}/g, ' ').replace(/\s+$/, '')).join('\n')
    .replace(/\n{3,}/g, '\n\n').trim();
  if (text.length < K.min) return { error: 'too-short' };
  if (text.length > K.max) return { error: 'too-long' };
  if (/\{\{|\}\}/.test(text)) return { error: 'no-placeholders' };        /* a fixed text: no variable, so none at its start or end either */
  if (LINK_RE.test(text)) return { error: 'no-links' };                   /* a link in the body is what turns a review into a refusal */
  if (ABUSE_RE.test(text)) return { error: 'abusive' };
  /* an offer inside an RSVP message makes Meta price it as marketing; the thank-you already is one */
  if (K.category === 'UTILITY' && PROMO_RE.test(text)) return { error: 'promotional' };
  if ((text.match(/\p{Extended_Pictographic}/gu) || []).length > 10) return { error: 'too-many-emoji' };
  return { text };
}

/* the body Meta gets for this kind */
export function bodyFor(kind, text) { return KINDS[kind] && KINDS[kind].promo ? text + '\n\n' + PROMO_LINE : text; }

/* The Meta payload of the event's own template, from the house template it replaces as Meta returned it
   ({ name, category, language, components }). The footer and every button are the base's, in the same order;
   the body is the client's fixed text. → { payload, body, footer, buttons, category } or { error } */
export function buildPayload(base, name, text, kind) {
  const K = KINDS[kind]; if (!K) return { error: 'bad-kind' };
  const comps = (base && base.components) || [];
  if (comps.some(c => c.type === 'HEADER')) return { error: 'base-has-header' };
  const btn = comps.find(c => c.type === 'BUTTONS');
  const src = (btn && btn.buttons) || [];
  if (!src.length) return { error: 'base-buttons' };
  const types = src.map(b => String(b.type || '').toUpperCase());
  if (K.promo) {
    /* the thank-you keeps our site button; a gift button of the base stays first, as the send fills button 0 */
    if (types.some(t => t !== 'URL') || !src.some(b => /^https:\/\/(www\.)?ishur\.io\//.test(String(b.url || '')))) return { error: 'base-no-promo' };
  } else if (types.some(t => t !== 'QUICK_REPLY')) return { error: 'base-buttons' };
  const buttons = src.map(b => (String(b.type).toUpperCase() === 'URL'
    ? { type: 'URL', text: String(b.text), url: String(b.url), ...(Array.isArray(b.example) && b.example.length ? { example: b.example.map(String) } : /\{\{1\}\}/.test(String(b.url)) ? { example: [String(b.url).replace('{{1}}', 'c1c5fcf5')] } : {}) }
    : { type: 'QUICK_REPLY', text: String(b.text) }));
  const footerC = comps.find(c => c.type === 'FOOTER');
  const footer = footerC && footerC.text ? String(footerC.text) : HOUSE_FOOTER;   /* never without the sender and opt-out line */
  const body = bodyFor(kind, text);
  if (body.length > 1024) return { error: 'too-long' };
  const category = K.category || String(base.category || 'MARKETING').toUpperCase();
  return { payload: { name, language: String(base.language || 'he'), category, allow_category_change: false,
    components: [{ type: 'BODY', text: body }, { type: 'FOOTER', text: footer }, { type: 'BUTTONS', buttons }] },
    body, footer, buttons: buttons.map(b => b.text), category };
}

export function parseRec(raw) {
  try { const r = typeof raw === 'string' ? JSON.parse(raw || 'null') : raw; return r && typeof r === 'object' && r.name && isKind(r.kind) ? r : null; } catch { return null; }
}

/* The name to send instead of `chosen` (the house template the engine picked for this guest), or ''. */
export function pick(rec, { kind, chosen } = {}) {
  if (!rec || rec.kind !== kind || rec.status !== 'APPROVED' || !OWN_RE.test(String(rec.name || ''))) return '';
  if (rec.want && rec.category && String(rec.category).toUpperCase() !== String(rec.want).toUpperCase()) return '';   /* Meta re-priced it: not ours to send */
  return rec.base && rec.base === chosen ? rec.name : '';
}

/* What a wave sends in place of the house template, in order: the event's own wording (a fixed text, no body values),
   then the older reminder sign-off (event-reminder.js: the house body + two lines, the six house values), else nothing.
   own = the evword record of this wave's kind, legacyName = pickEventReminder(...)'s answer. */
export function waveOwn({ own, legacyName = '', wave, chosen }) {
  const kind = kindOfWave(wave);
  const name = kind ? pick(own, { kind, chosen }) : '';
  if (name) return { name, fixed: true, src: 'own' };
  if (legacyName) return { name: legacyName, fixed: false, src: 'signoff' };
  return { name: '', fixed: false, src: '' };
}

/* The lock. sends = the sends of this kind: [{ date:'YYYY-MM-DD'|'', sent:boolean }]; today/hm in Israel time.
   → { open, until:'YYYY-MM-DD'|'', why:''|'already-sent'|'locked' }. A send with no day yet keeps the wording open. */
export function cutoff(sends, { today, hm }) {
  const ahead = (sends || []).filter(s => s && !s.sent);
  if (!ahead.length) return { open: false, until: '', why: 'already-sent' };
  const dated = ahead.map(s => String(s.date || '').slice(0, 10)).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  const openOne = dated.find(d => d > today || (d === today && String(hm || '') < '06:00'));
  if (openOne) return { open: true, until: openOne, why: '' };
  if (dated.length < ahead.length) return { open: true, until: '', why: '' };   /* a send whose day was not picked yet */
  return { open: false, until: dated[dated.length - 1] || '', why: 'locked' };
}

/* the status in the board's words (never an error word on a customer page) */
export function statusHe(rec) {
  const s = String((rec && rec.status) || '').toUpperCase();
  if (s === 'APPROVED') return rec.want && rec.category && String(rec.category).toUpperCase() !== String(rec.want).toUpperCase() ? 'נדחה' : 'אושר';
  if (s === 'PENDING' || s === 'IN_APPEAL') return 'ממתין לאישור';
  if (s === 'REJECTED' || s === 'FAILED' || s === 'PAUSED' || s === 'DISABLED') return 'נדחה';
  return '';
}
/* Meta's reason in plain words; unknown reasons are not shown to a client */
export function reasonHe(rec) {
  const r = String((rec && rec.reason) || '').toUpperCase();
  if (rec && rec.status === 'APPROVED' && rec.want && rec.category && String(rec.category).toUpperCase() !== String(rec.want).toUpperCase()) return 'וואטסאפ סיווגו את הנוסח כהודעה שיווקית';
  if (/INVALID_FORMAT/.test(r)) return 'מבנה ההודעה לא התקבל';
  if (/PROMOTIONAL|TAG_CONTENT_MISMATCH|INCORRECT_CATEGORY/.test(r)) return 'וואטסאפ סיווגו את הנוסח כהודעה שיווקית';
  if (/ABUSIVE|SCAM/.test(r)) return 'התוכן לא עומד בכללי וואטסאפ';
  return '';
}
export const WHY_HE = {
  'too-short': 'הנוסח קצר מדי', 'too-long': 'הנוסח ארוך מדי', 'no-placeholders': 'בלי סוגריים מסולסלים', 'no-links': 'בלי קישורים בגוף ההודעה',
  abusive: 'יש בנוסח מילים שוואטסאפ לא מאשרים', promotional: 'הודעת אישור הגעה לא יכולה לכלול מבצע או הצעת מכירה', 'too-many-emoji': 'עד 10 אימוג\'י',
  'too-many': 'הגעתם למספר השינויים האפשרי להודעה הזו', locked: 'השליחה של היום כבר נעולה', 'already-sent': 'ההודעה כבר נשלחה',
};

/* what a screen may see of a record */
export function publicRec(rec) {
  if (!rec) return null;
  return { kind: rec.kind, status: rec.status, status_he: statusHe(rec), reason_he: reasonHe(rec), text: rec.text || '', body: rec.body || '', footer: rec.footer || '',
    buttons: rec.buttons || [], at: rec.at || '', n: rec.n || 0, left: Math.max(0, MAX_SUBMITS - (rec.n || 0)), name: rec.name };
}

/* ── §2 KV + Meta ─────────────────────────────────────────────────────────── */

export async function wordingRaw(env, token, kind) {
  if (!env || !env.RATE || !isKind(kind)) return null;
  return parseRec(await env.RATE.get(KEY(token, kind)).catch(() => null));
}
/* the approved one only: what the engine and the preview ask for */
export async function wordingFor(env, token, kind) {
  const r = await wordingRaw(env, token, kind);
  return r && r.status === 'APPROVED' ? r : null;
}
const save = (env, token, rec) => env.RATE.put(KEY(token, rec.kind), JSON.stringify(rec), { expirationTtl: 400 * 86400 });
const graph = (env, path, init = {}) => (init.fetchFn || fetch)('https://graph.facebook.com/v21.0/' + path, { method: init.method, body: init.body, headers: { Authorization: 'Bearer ' + env.WA_TOKEN_GUESTS, ...(init.headers || {}) } })
  .then(r => r.json()).catch(() => ({}));
const stagingOn = env => !!env && env.STAGING === '1';
const histOf = prev => (Array.isArray(prev && prev.hist) ? prev.hist : []);
const asHist = prev => (prev && prev.name ? [{ name: prev.name, id: prev.id || '', h: hashOf(prev.body || ''), base: prev.base || '', status: prev.status, deleted: false }] : []);

/* baseName = the house template this event would send for this kind today.
   d: { by?, dry?, fetchFn?, logEvent?, today? (Israel day, for the daily counter) } → { ok, rec?, why?, payload?, same?, reused? } */
/* staging only, and only without a token: the house shape of the kind (never read from Meta, never sent to it) */
const stagingBase = (kind, name) => ({ name, category: 'MARKETING', language: 'he', components: [{ type: 'BODY', text: '' }, { type: 'FOOTER', text: HOUSE_FOOTER },
  { type: 'BUTTONS', buttons: kind === 'thanks' ? [{ type: 'URL', text: 'רוצים כזה לאירוע שלנו', url: 'https://ishur.io/' }] : ['מגיע/ה', 'לא מגיע/ה', 'עדיין לא ידוע'].map(text => ({ type: 'QUICK_REPLY', text })) }] });
export async function submitWording(env, token, kind, textIn, baseName, d = {}) {
  if (!isKind(kind)) return { ok: false, why: 'bad-kind' };
  /* the text first: what is wrong with it is said in plain words, whatever the state of the connection to Meta */
  const c = cleanWording(textIn, kind);
  if (c.error) return { ok: false, why: c.error };
  /* staging has no token of the WhatsApp account: the flow is tried there against the house shape, and nothing leaves */
  const assumed = stagingOn(env) && !env.WA_TOKEN_GUESTS;
  if (!env.RATE || (!env.WA_TOKEN_GUESTS && !assumed)) return { ok: false, why: 'wa-not-configured' };
  if (!baseName) return { ok: false, why: 'base-not-found' };
  const prev = await wordingRaw(env, token, kind);
  const body = bodyFor(kind, c.text);
  /* the same words on the same base are already at Meta: never a second copy */
  if (!d.dry && prev && prev.body === body && prev.base === baseName && (prev.status === 'PENDING' || prev.status === 'APPROVED')) return { ok: true, rec: prev, same: true };
  const j0 = assumed ? { data: [stagingBase(kind, baseName)] } : await graph(env, `${WABA}/message_templates?name=${encodeURIComponent(baseName)}&fields=name,status,category,language,components`, { fetchFn: d.fetchFn });
  const base = (j0.data || []).find(x => x.name === baseName);
  if (!base) return { ok: false, why: 'base-not-found' };
  const n = (prev && prev.n ? prev.n : 0) + 1, name = nameFor(token, kind, n);
  const b = buildPayload(base, name, c.text, kind);
  if (b.error) return { ok: false, why: b.error };
  if (d.dry) return { ok: true, dry: true, payload: b.payload, body: b.body, footer: b.footer, buttons: b.buttons, base: baseName };
  const hist = [...histOf(prev), ...asHist(prev)].slice(-8);
  const common = { kind, base: baseName, text: c.text, body: b.body, footer: b.footer, buttons: b.buttons, want: b.category, at: new Date().toISOString(), checked: '', by: String(d.by || '').slice(0, 60) };
  /* a wording this event already has at Meta (it was replaced, not deleted): point at it again, no new template */
  const old = hist.find(x => x.id && !x.deleted && x.base === baseName && x.h === hashOf(b.body) && x.name !== (prev && prev.name));
  if (old && !stagingOn(env)) {
    let rec = { ...common, n: prev.n, name: old.name, id: old.id, category: b.category, status: 'PENDING', reason: '', hist: hist.filter(x => x !== old) };
    await save(env, token, rec);
    rec = await refreshWording(env, token, rec, { fetchFn: d.fetchFn });
    return { ok: true, rec, reused: true };
  }
  if (n > MAX_SUBMITS) return { ok: false, why: 'too-many' };
  /* staging holds the real account's token: it never writes a template into the real WhatsApp account */
  if (stagingOn(env)) {
    const rec = { ...common, n, name, id: '', category: b.category, status: 'PENDING', reason: '', staging: true, hist };
    await save(env, token, rec);
    return { ok: true, rec, staging: true };
  }
  const dayKey = 'evwordday:' + String(d.today || new Date().toISOString().slice(0, 10));
  const made = Number(await env.RATE.get(dayKey).catch(() => 0)) || 0;
  if (made >= MAX_DAY) return { ok: false, why: 'busy' };
  await env.RATE.put(dayKey, String(made + 1), { expirationTtl: 2 * 86400 }).catch(() => {});
  const j = await graph(env, `${WABA}/message_templates`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b.payload), fetchFn: d.fetchFn });
  const rec = { ...common, n, name, id: j.id || '', category: String(j.category || b.category).toUpperCase(), status: j.id ? String(j.status || 'PENDING').toUpperCase() : 'FAILED',
    reason: j.id ? '' : String((j.error && (j.error.error_user_msg || j.error.message)) || 'submit-failed').slice(0, 200), hist };
  await save(env, token, rec);
  if (d.logEvent) await d.logEvent(env, { area: 'מטא', action: `נוסח אישי (${KINDS[kind].label}) ${rec.status === 'FAILED' ? 'לא התקבל בהגשה' : 'הוגש לאישור'}`, ok: rec.status !== 'FAILED', review: rec.status === 'FAILED', token, ref: name, detail: rec.reason || 'על בסיס ' + baseName }).catch(() => {});
  return { ok: rec.status !== 'FAILED', rec };
}

/* Meta's answer for one record; saves, and reports only when the status moved. → the record */
export async function refreshWording(env, token, rec, d = {}) {
  if (!rec || !rec.id || stagingOn(env)) return rec;
  const j = await graph(env, `${rec.id}?fields=name,status,rejected_reason,category`, { fetchFn: d.fetchFn });
  const st = String(j.status || '').toUpperCase();
  const was = rec.status;
  rec.checked = new Date().toISOString();
  if (st) { rec.status = st; rec.reason = st === 'REJECTED' ? String(j.rejected_reason || '') : ''; if (j.category) rec.category = String(j.category).toUpperCase(); }
  await save(env, token, rec);
  if (st && st !== was) {
    const good = st === 'APPROVED' && !!pick(rec, { kind: rec.kind, chosen: rec.base });
    if (d.logEvent) await d.logEvent(env, { area: 'מטא', action: `נוסח אישי (${KINDS[rec.kind].label}): ${good ? 'אושר' : st}`, ok: good, review: !good, token, ref: rec.name, detail: rec.reason || (good ? '' : 'קטגוריה ' + rec.category) }).catch(() => {});
    if (d.notify) await d.notify(`${good ? '✅' : '⛔'} *נוסח אישי · ${KINDS[rec.kind].label} · ${good ? 'אושר' : st}* · אירוע ${String(token).slice(0, 8)} · ${rec.name}${rec.reason ? ' · ' + rec.reason : ''}${good ? '' : '\nההודעה ממשיכה לצאת בנוסח הרגיל.'}`).catch(() => {});
  }
  return rec;
}

/* the cron: every PENDING record is asked about. d: { kvPrefix(env, prefix) → {'<token>:<kind>': raw}, logEvent?, notify?, fetchFn? } */
export async function checkWordings(env, d = {}) {
  if (!env.RATE || !env.WA_TOKEN_GUESTS || !d.kvPrefix) return { checked: 0 };
  const all = await d.kvPrefix(env, 'evword:');
  let checked = 0;
  for (const [k, raw] of Object.entries(all || {})) {
    const rec = parseRec(raw), token = String(k).slice(0, 36);
    if (!rec || rec.status !== 'PENDING' || !rec.id) continue;
    await refreshWording(env, token, rec, d); checked++;
  }
  return { checked };
}

/* Templates this file created and nobody will send again: the ones a record replaced, and the record's own template
   once the event is RETIRE_DAYS behind. dry (the default) only lists. A real run needs cfg:evword_cleanup = on, and
   never runs on staging. Deleting is by the template's own id AND name, so only that one template can go.
   d: { kvPrefix, eventDate(token) → 'YYYY-MM-DD'|'', today, dry?, fetchFn?, logEvent? } → { list, deleted } */
export async function cleanupWordings(env, d = {}) {
  if (!env.RATE || !d.kvPrefix) return { list: [], deleted: 0 };
  const dry = d.dry !== false || stagingOn(env) || String((await env.RATE.get('cfg:evword_cleanup').catch(() => '')) || '').replace(/[{}"\s]|value:/g, '') !== 'on';
  const all = await d.kvPrefix(env, 'evword:');
  const list = []; let deleted = 0;
  for (const [k, raw] of Object.entries(all || {})) {
    const rec = parseRec(raw), token = String(k).slice(0, 36); if (!rec) continue;
    const evd = d.eventDate ? String((await d.eventDate(token)) || '') : '';
    const over = /^\d{4}-\d{2}-\d{2}$/.test(evd) && d.today && Math.round((Date.parse(d.today) - Date.parse(evd)) / 864e5) > RETIRE_DAYS;
    const todo = histOf(rec).filter(x => x.id && !x.deleted && OWN_RE.test(x.name)).map(x => ({ x, why: 'replaced' }));
    if (over && rec.id && !rec.retired && OWN_RE.test(rec.name)) todo.push({ x: rec, why: 'event-over', own: true });
    let changed = false;
    for (const t of todo) {
      list.push({ token: token.slice(0, 8), kind: rec.kind, name: t.x.name, why: t.why });
      if (dry) continue;
      const j = await graph(env, `${WABA}/message_templates?hsm_id=${encodeURIComponent(t.x.id)}&name=${encodeURIComponent(t.x.name)}`, { method: 'DELETE', fetchFn: d.fetchFn });
      if (j && j.success) { deleted++; changed = true; if (t.own) { rec.retired = true; rec.was = rec.status; rec.status = 'REPLACED'; } else t.x.deleted = true; }
    }
    if (changed) await save(env, token, rec);
  }
  if (deleted && d.logEvent) await d.logEvent(env, { area: 'מטא', action: 'ניקוי תבניות של נוסח אישי שהוחלפו', ok: true, detail: deleted + ' תבניות נמחקו במטא' }).catch(() => {});
  return { list, deleted, dry };
}

/* ── §3 route ─────────────────────────────────────────────────────────────
   POST /api/event-wording   the client (the event's token) or the team (admin_key)
     {token}                                   → { ok, kinds: [{ kind, label, rec, house, cutoff, current, invite? }] }
     {token, action:'preview', kind, text}     → the exact message Meta would get (nothing is submitted, nothing is saved)
     {token, action:'set', kind, text}         → submits to Meta
     {token, action:'drop', kind}              → back to the house wording (the template stays at Meta until cleanup)
     {admin_key, token, action:'check', kind}  → reads Meta's status now
     {admin_key, action:'cleanup', dry?}       → the templates cleanup would delete; deletes only with dry:false + the switch
   deps: { okJson, deny, isAdmin, tokenRecord, overBudget, logEvent, notify, actor(request, body) → name,
           info(env, token) → { ok, today, hm, kinds: { <kind>: { base, sends, house:{body,footer,buttons}, legacy } }, extra } ,
           kvPrefix, eventDate } */
/* the invitation's 25-hour rule (dashboard.html CT_HOURS, 22/10): Meta may take up to 24 hours, the sends start at 09:00.
   A wording submitted later than 08:00 on the day before its send may not be approved in time: the client is told and
   says "I understand" before it is submitted, and that is kept (ctack:, as for the invitation). */
export const SOON_HE = 'השליחה הזו יוצאת בקרוב. וואטסאפ בדרך כלל מאשרים נוסח תוך שעה, אבל זה יכול לקחת עד 24 שעות. אם הנוסח לא יאושר עד מועד השליחה, ההודעה תצא בנוסח הרגיל.';
export function soonFor(co, { today, hm }) {
  if (!co || !co.open || !co.until) return false;
  if (co.until <= today) return true;
  const next = new Date(Date.parse(today + 'T12:00:00Z') + 86400e3).toISOString().slice(0, 10);
  return co.until === next && String(hm || '') >= '08:00';
}
export async function handleEventWording(request, env, origin, deps) {
  const { okJson, deny } = deps;
  let b = {}; try { b = await request.json(); } catch { return deny(400, 'bad-json', origin); }
  const admin = deps.isAdmin(env, b.admin_key);
  if (b.action === 'cleanup') {
    if (!admin) return deny(403, 'bad-admin-key', origin);
    return okJson({ ok: true, ...(await cleanupWordings(env, { kvPrefix: deps.kvPrefix, eventDate: deps.eventDate, today: deps.today(), dry: b.dry !== false, logEvent: deps.logEvent })) }, origin);
  }
  const token = String(b.token || '').trim();
  if (!/^[0-9a-f-]{36}$/.test(token)) return deny(400, 'bad-token', origin);
  if (!admin && !(await deps.tokenRecord(env, token))) return deny(404, 'unknown-token', origin);
  const info = await deps.info(env, token);
  if (!info || !info.ok) return okJson({ ok: false, why: 'no-event' }, origin);
  const view = async kind => {
    const k = info.kinds[kind], rec = await wordingRaw(env, token, kind);
    const own = !!pick(rec, { kind, chosen: k.base });
    return { kind, label: KINDS[kind].label, max: KINDS[kind].max, min: KINDS[kind].min, promo: KINDS[kind].promo ? PROMO_LINE : '', rec: publicRec(rec && rec.status !== 'REPLACED' ? rec : null),
      left: Math.max(0, MAX_SUBMITS - ((rec && rec.n) || 0)), house: k.house || null, cutoff: cutoff(k.sends, info), soon: soonFor(cutoff(k.sends, info), info), soon_he: SOON_HE, on: k.on !== false,
      current: own ? 'own' : k.legacy ? 'signoff' : 'house', ...(admin ? { base: k.base, template: rec ? rec.name : '', meta_status: rec ? rec.status : '', meta_reason: rec ? rec.reason || '' : '', category: rec ? rec.category || '' : '' } : {}) };
  };
  if (!b.action) return okJson({ ok: true, kinds: await Promise.all(Object.keys(KINDS).map(view)), ...(info.extra || {}) }, origin);
  const kind = String(b.kind || '');
  if (!isKind(kind)) return deny(400, 'bad-kind', origin);
  const k = info.kinds[kind];
  if (b.action === 'check') {
    if (!admin) return deny(403, 'bad-admin-key', origin);
    const rec = await wordingRaw(env, token, kind);
    if (rec && rec.id) await refreshWording(env, token, rec, { logEvent: deps.logEvent, notify: deps.notify });
    return okJson({ ok: true, ...(await view(kind)) }, origin);
  }
  if (b.action === 'drop') {
    const rec = await wordingRaw(env, token, kind);
    if (rec && rec.status !== 'REPLACED') {
      rec.was = rec.status; rec.status = 'REPLACED'; rec.checked = new Date().toISOString();
      await save(env, token, rec);
      if (deps.logEvent) await deps.logEvent(env, { area: 'מטא', action: `נוסח אישי (${KINDS[kind].label}) בוטל, חוזרים לנוסח הרגיל`, ok: true, token, ref: rec.name }).catch(() => {});
    }
    return okJson({ ok: true, ...(await view(kind)) }, origin);
  }
  if (b.action !== 'set' && b.action !== 'preview') return deny(400, 'bad-action', origin);
  const dry = b.action === 'preview';
  /* the lock: the team may still fix a wording on the send's own morning; nobody can once the send went out */
  const co = cutoff(k.sends, info);
  if (!co.open && (co.why === 'already-sent' || !admin)) return okJson({ ok: false, why: co.why, why_he: WHY_HE[co.why] || '', cutoff: co }, origin);
  /* a send that is close: the client says "I understand" first (never asked of the team, never on a preview) */
  const soon = !dry && !admin && soonFor(co, info);
  if (soon && b.ack_soon !== true) return okJson({ ok: false, why: 'ack-soon', why_he: SOON_HE, cutoff: co }, origin);
  if (await deps.overBudget(env, `rl:evword${dry ? 'p' : ''}:${token}:${kind}`, dry ? 60 : RATE_PER_DAY, 86400)) return deny(429, 'slow-down', origin);
  const out = await submitWording(env, token, kind, b.text, k.base, { dry, by: admin ? await deps.actor(request, b).catch(() => 'צוות') : 'לקוח', logEvent: deps.logEvent, today: info.today });
  if (!out.ok) return okJson({ ok: false, why: out.why || '', why_he: WHY_HE[out.why] || '', cutoff: co }, origin);
  if (dry) return okJson({ ok: true, preview: { text: out.body, footer: out.footer, buttons: out.buttons }, ...(admin ? { payload: out.payload, base: out.base } : {}), cutoff: co }, origin);
  if (soon && !out.same && env.RATE) {
    const ack = { at: new Date().toISOString(), send: kind, date: co.until, template_id: String(out.rec.id || out.rec.name || ''), shown: SOON_HE, ip: request.headers ? request.headers.get('cf-connecting-ip') || '' : '', ua: request.headers ? String(request.headers.get('user-agent') || '').slice(0, 200) : '', country: request.headers ? request.headers.get('cf-ipcountry') || '' : '' };
    await env.RATE.put('ctack:' + token + ':' + Date.now(), JSON.stringify(ack), { expirationTtl: 400 * 86400 }).catch(() => {});
    if (deps.logEvent) await deps.logEvent(env, { area: 'לוח', action: 'הלקוח הגיש נוסח אישי קרוב למועד השליחה, אחרי שראה שייתכן שלא יאושר בזמן', ok: true, token, ref: kind, detail: `${co.until} · ${ack.ip}` }).catch(() => {});
  }
  if (!out.same && deps.notify) await deps.notify(`📝 *נוסח אישי · ${KINDS[kind].label}* · אירוע ${token.slice(0, 8)} · הוגש למטא (${out.rec.name})${out.staging ? ' · סביבת בדיקות, לא נשלח למטא' : ''}\n${String(out.rec.text).slice(0, 300)}`).catch(() => {});
  return okJson({ ok: true, same: !!out.same, reused: !!out.reused, ...(await view(kind)) }, origin);
}
