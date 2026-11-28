/* ============================================================================
   ishur.io · btn-map.js · an invitation with the event's own answer buttons (23/11 Shalev, Esti Ziv's bar mitzvah)
   ----------------------------------------------------------------------------
   One event, one template with its own quick-reply buttons ("מגיע לכותל" · "מגיע למסעדה" · …). Nothing here is
   special-cased per token: the event's record says what each button means.

     btnmap:<token>  = { template, labels:{part:'כותל',…}, buttons:{ '<button text>': {rsvp:'מגיע'|'לא מגיע', part|null} } }
     bpart:<token>:<guest_id> = {part, rsvp, via, at}; the part also rides in the key's metadata {p} (one list call)
     bsent:<token>:<guest_id> = the one send of the template to that guest (never twice)

   Inbound (index.js): after the guest is known, before the follow-up / party blocks, applyBtnMap() turns a tap — or
   the same words typed — into an ordinary RSVP for the existing flow (seats question as today) and records the part.
   Every other event has no btnmap: record and is untouched.

   The board counts a part only for a guest whose status is confirmed (read time), so a later decline by call, by the
   host or by a generic button needs no clearing here.

   §1 pure (test/btn-map.test.mjs) · §2 KV · §3 inbound hook · §4 admin route
   ========================================================================== */

/* ── §1 pure ──────────────────────────────────────────────────────────────── */

/* the record's shape (28/11 evening, generalised for the client's own buttons):
     { template, src:'custom'|'', choices:[{id, label, mean:'yes'|'no'|'maybe'}],
       buttons:{ '<button text>': {rsvp:'מגיע'|'לא מגיע'|'מתלבט', choice:id|null} } }
   The first record (Esti, live since 28/11) was { labels:{kotel,…}, buttons:{text:{rsvp, part}} } — still read. */
export const RSVP_OF = { yes: 'מגיע', no: 'לא מגיע', maybe: 'מתלבט' };
export const MEAN_OF = { 'מגיע': 'yes', 'לא מגיע': 'no', 'מתלבט': 'maybe' };
/* the house buttons every invitation already has; the generic parser reads them (never in a map) */
export const DEFAULT_BUTTONS = [{ text: 'מגיע/ה', mean: 'yes' }, { text: 'לא מגיע/ה', mean: 'no' }, { text: 'עדיין לא ידוע', mean: 'maybe' }];
/* Meta allows up to 10 buttons on a template (quick replies included); WhatsApp folds more than 3 into "see all options".
   Our cap is 6 (coordinator 28/11), so the list a guest scrolls stays short. */
export const MAX_BUTTONS = 6, MAX_BTN_CHARS = 25, MAX_LABEL = 30;

/* the words people type, made comparable: bidi marks, emoji/punctuation, extra spaces, and the gendered/plural
   forms of מגיע (מגיעה, מגיעים, מגיע/ה) */
export function normBtnText(s) {
  return String(s == null ? '' : s)
    .replace(/[‎‏‪-‮⁦-⁩]/g, '')
    .replace(/[\p{Extended_Pictographic}️‍]/gu, ' ')
    .replace(/[!.,?׃:;"'()\-–]/g, ' ')
    .replace(/מגיע\/ה|מגיעה|מגיעים|מגיעות/g, 'מגיע')
    .replace(/\s+/g, ' ').trim();
}

/* The client's button list from the board: [{text, mean, label?}] in order. → {buttons} cleaned, or {error, at?}.
   Rules: 1..6 buttons, each 1–25 characters with at least one letter or digit (no emoji-only), no two the same
   (as a guest would type them), a meaning for each, at least one "coming" and one "not coming". */
export function validateButtons(list) {
  if (!Array.isArray(list) || !list.length) return { error: 'no-buttons' };
  if (list.length > MAX_BUTTONS) return { error: 'too-many' };
  const out = [], seen = new Set();
  for (let i = 0; i < list.length; i++) {
    const x = list[i] || {};
    const text = String(x.text == null ? '' : x.text).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text) return { error: 'empty', at: i };
    if ([...text].length > MAX_BTN_CHARS) return { error: 'too-long', at: i };
    if (!/[\p{L}\p{N}]/u.test(text)) return { error: 'emoji-only', at: i };
    if (/[{}<>]/.test(text)) return { error: 'bad-chars', at: i };
    const k = normBtnText(text);
    if (seen.has(k)) return { error: 'duplicate', at: i };
    seen.add(k);
    if (!RSVP_OF[x.mean]) return { error: 'no-meaning', at: i };
    const label = String(x.label == null ? '' : x.label).replace(/\s+/g, ' ').replace(/[{}<>]/g, '').trim().slice(0, MAX_LABEL);
    out.push({ text, mean: x.mean, label });
  }
  if (!out.some(b => b.mean === 'yes')) return { error: 'need-yes' };
  if (!out.some(b => b.mean === 'no')) return { error: 'need-no' };
  return { buttons: out };
}
const isDefault = b => DEFAULT_BUTTONS.some(d => d.text === b.text && d.mean === b.mean);
export function isDefaultSet(buttons) { return Array.isArray(buttons) && buttons.length === DEFAULT_BUTTONS.length && buttons.every((b, i) => b.text === DEFAULT_BUTTONS[i].text && b.mean === DEFAULT_BUTTONS[i].mean); }

/* the map saved when Meta approves the client's template: every non-house button becomes a choice (c1…), shown on the
   board under its attendance group with the client's label (or the button text). null = nothing custom → no map. */
export function mapFromButtons(template, buttons) {
  const v = validateButtons(buttons); if (v.error) return null;
  const choices = [], map = {};
  let n = 0;
  for (const b of v.buttons) {
    if (isDefault(b)) continue;
    const id = 'c' + (++n);
    choices.push({ id, label: b.label || b.text, mean: b.mean });
    map[b.text] = { rsvp: RSVP_OF[b.mean], choice: id };
  }
  if (!choices.length) return null;
  return { template: String(template || ''), src: 'custom', choices, buttons: map };
}

/* a stored record, validated (both shapes). null when unusable. */
export function normBtnMap(rec) {
  if (!rec || typeof rec !== 'object' || !rec.buttons || typeof rec.buttons !== 'object') return null;
  const choices = [];
  const byId = {};
  if (Array.isArray(rec.choices)) for (const c of rec.choices) {
    const id = String((c && c.id) || '').trim(); if (!/^[a-z0-9_]{1,20}$/.test(id) || byId[id] || !RSVP_OF[c.mean]) continue;
    /* 29/11 (Richard): phrase = how the board names a guest who chose this button ("מגיעים לכותל"); optional, text only */
    const phrase = String(c.phrase || '').replace(/[<>{}\[\]\\`|*_~#]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
    byId[id] = { id, label: String(c.label || id).slice(0, MAX_LABEL), mean: c.mean, ...(phrase ? { phrase } : {}) }; choices.push(byId[id]);
  }
  const buttons = {};
  for (const [text, v] of Object.entries(rec.buttons)) {
    const t = String(text || '').trim();
    if (!t || [...t].length > MAX_BTN_CHARS || !v) continue;
    const rsvp = MEAN_OF[v.rsvp] ? v.rsvp : '';
    if (!rsvp) continue;
    let choice = v.choice != null ? String(v.choice) : v.part != null ? String(v.part) : '';
    if (choice && !byId[choice]) {   /* the first record: the part ids with labels:{} */
      const lab = rec.labels && rec.labels[choice];
      if (!/^[a-z0-9_]{1,20}$/.test(choice)) choice = '';
      else { byId[choice] = { id: choice, label: String(lab || choice).slice(0, MAX_LABEL), mean: MEAN_OF[rsvp] }; choices.push(byId[choice]); }
    }
    buttons[t] = { rsvp, choice: choice || null };
  }
  if (!Object.keys(buttons).length) return null;
  const labels = {}; for (const c of choices) labels[c.id] = c.label;
  return { template: String(rec.template || ''), src: String(rec.src || ''), choices, labels, buttons };
}

/* the meaning of one inbound text on this event: {rsvp, choice} | null (not one of the event's buttons) */
export function btnAnswerOf(map, text) {
  const m = normBtnMap(map);
  const t = normBtnText(text);
  if (!m || !t) return null;
  for (const [k, v] of Object.entries(m.buttons)) if (normBtnText(k) === t) return { rsvp: v.rsvp, choice: v.choice };
  return null;
}

/* the board's status for a meaning, and whether a guest's stored choice still counts (their answer matches it) */
const STATUS_OF = { yes: 'confirmed', no: 'declined', maybe: 'undecided' };
export function choiceCounts(guests, answers, choices) {
  const out = {}; for (const c of choices || []) out[c.id] = { n: 0, seats: 0 };
  out.none = { n: 0, seats: 0 };
  const byId = Object.fromEntries((choices || []).map(c => [c.id, c]));
  for (const g of guests || []) {
    if (!g) continue;
    const c = byId[(answers && g.id && answers[g.id]) || ''];
    if (c && STATUS_OF[c.mean] === g.status) { out[c.id].n++; out[c.id].seats += g.status === 'confirmed' ? (Number(g.seats) || 1) : 0; }
    else if (g.status === 'confirmed') { out.none.n++; out.none.seats += Number(g.seats) || 1; }
  }
  return out;
}
/* the first record's counts (kotel / restaurant / both + none), kept for its tests */
export function partCounts(guests, answers) {
  const c = choiceCounts(guests, answers, ['kotel', 'restaurant', 'both'].map(id => ({ id, mean: 'yes' })));
  return { kotel: c.kotel, restaurant: c.restaurant, both: c.both, none: c.none };
}

/* Israel time house rule for starting a conversation: never Fri 14:00 → Sun 06:00, and only 09:00–20:00 */
export function sendHoursOpen(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map(x => [x.type, x.value]));
  const h = Number(p.hour), d = p.weekday;
  if ((d === 'Fri' && h >= 14) || d === 'Sat' || (d === 'Sun' && h < 6)) return false;
  return h >= 9 && h < 20;
}

/* ── §2 KV ────────────────────────────────────────────────────────────────── */

export async function btnMapOf(env, token) {
  if (!env || !env.RATE || !token) return null;
  try { return normBtnMap(JSON.parse((await env.RATE.get('btnmap:' + token)) || 'null')); } catch { return null; }
}

export async function hideUnchosen(env, token) {
  try { return !!(env && env.RATE && token && await env.RATE.get('btnhide:' + token)); } catch { return false; }
}

export async function putPart(env, token, guestId, hit, via = 'whatsapp') {
  if (!env.RATE || !token || !guestId || !hit) return null;
  const k = `bpart:${token}:${guestId}`;
  const part = String(hit.choice || hit.part || '');
  const rec = { part, rsvp: hit.rsvp, via, at: new Date().toISOString() };
  await env.RATE.put(k, JSON.stringify(rec), { metadata: { p: part, r: hit.rsvp }, expirationTtl: 400 * 86400 });
  return rec;
}

/* { guest_id: part } for the whole event, following the cursor */
export async function listParts(env, token) {
  const out = {};
  if (!env.RATE || !token) return out;
  let cursor;
  for (let i = 0; i < 20; i++) {
    const l = await env.RATE.list({ prefix: `bpart:${token}:`, cursor });
    for (const k of l.keys || []) { const m = k.metadata || {}; if (m.p) out[k.name.slice(`bpart:${token}:`.length)] = m.p; }
    if (l.list_complete || !l.cursor) break;
    cursor = l.cursor;
  }
  return out;
}

/* ── §3 inbound hook ─────────────────────────────────────────────────────────
   → null (not this event's button: the caller goes on as before) or the RSVP to run through the existing flow:
   { kind:'rsvp', outcome } — no party, so "מגיע" asks how many exactly like the generic button. */
export function inboundText(msg) {
  if (!msg) return '';
  if (msg.type === 'button') return String((msg.button && (msg.button.text || msg.button.payload)) || '');
  if (msg.type === 'interactive') { const i = msg.interactive || {}; return String((i.button_reply && i.button_reply.title) || ''); }
  if (msg.type === 'text') return String((msg.text && msg.text.body) || '');
  return '';
}
export function alreadyCounted(guest) { return !!guest && String(guest.rsvp || '').trim() === 'מגיע' && Number(guest.party) > 0; }
export function partThanks(label) { return label ? `מעולה, עדכנו: ${label}. נתראה! 🎉` : 'מעולה, עדכנו. נתראה! 🎉'; }
export async function applyBtnMap(env, guest, msg, deps = {}) {
  try {
    if (!env || !env.RATE || !guest || !guest.token || !guest.guest_id) return null;
    const map = await btnMapOf(env, guest.token);
    if (!map) return null;
    const hit = btnAnswerOf(map, inboundText(msg));
    if (!hit) return null;
    await putPart(env, guest.token, guest.guest_id, hit, msg.type === 'text' ? 'text' : 'button');
    /* coordinator 28/11: a guest already confirmed with a count keeps it — only the part changes, no "כמה תהיו?" again */
    const keep = hit.rsvp === 'מגיע' && alreadyCounted(guest);
    if (deps.logEvent) await deps.logEvent(env, { area: 'ווצאפ', action: `כפתור של האירוע${keep ? ' (מאושר, הכמות נשמרה)' : ''}: ${hit.rsvp}${hit.choice ? ' · ' + (map.labels[hit.choice] || hit.choice) : ''}`, ok: true, token: guest.token, detail: guest.name || '' }).catch(() => {});
    if (keep) return { kind: 'part', outcome: 'מגיע', party: guest.party, reply: partThanks(map.labels[hit.choice] || '') };
    return { kind: 'rsvp', outcome: hit.rsvp };
  } catch { return null; }
}

/* ── §4 admin route ──────────────────────────────────────────────────────────
   POST /api/btnmap {admin_key, token, action}
     'get'                       → { map, sent }
     'set', map:{…}              → stores btnmap:<token> (validated)
     'hide_unchosen', on?        → btnhide:<token>: the board hides "אישר/ה, בלי בחירה" (on:false shows it again)
     'send', guest_id, dry?      → sends the map's template to ONE guest of the event, once ever (bsent:), with the
                                   house hours, opt-out, wrong-number and approval checks. The script paces these.
   deps: { isAdmin, deny, okJson, readSnapshot, sendTemplate, templateApproved, normPhone, isIlMobile?, logEvent } */
export async function handleBtnMap(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!d.isAdmin(env, b.admin_key)) return d.deny(403, 'bad-admin-key', origin);
  const token = String(b.token || '').trim();
  if (!/^[0-9a-f-]{36}$/.test(token) || !env.RATE) return d.deny(400, 'bad-token', origin);
  if (b.action === 'set') {
    const m = normBtnMap(b.map);
    if (!m || !/^[a-z0-9_]{3,60}$/.test(m.template)) return d.deny(422, 'bad-map', origin);
    await env.RATE.put('btnmap:' + token, JSON.stringify(m));
    await d.logEvent(env, { area: 'תבניות', action: 'מפת כפתורים לאירוע נשמרה', ok: true, token, detail: m.template + ' · ' + Object.keys(m.buttons).join(' | ') }).catch(() => {});
    return d.okJson({ ok: true, map: m }, origin);
  }
  /* 28/11 (Richard, Esti): "אישר/ה, בלי בחירה" can be hidden on one event's board (guests who confirmed before the
     buttons existed). Kept beside the map (btnhide:<token>), not inside it: the map is rewritten whenever the client's
     wording is approved again, and this choice must survive that. Board only; nothing is sent, no answer changes. */
  if (b.action === 'hide_unchosen') {
    if (b.on === false) await env.RATE.delete('btnhide:' + token); else await env.RATE.put('btnhide:' + token, '1');
    await d.logEvent(env, { area: 'לוח', action: `"אישר/ה, בלי בחירה" בלוח: ${b.on === false ? 'מוצג' : 'מוסתר'} (צוות)`, ok: true, token }).catch(() => {});
    return d.okJson({ ok: true, hide_unchosen: b.on !== false }, origin);
  }
  const map = await btnMapOf(env, token);
  if (b.action === 'send') {
    if (!map) return d.okJson({ ok: false, error: 'no-map' }, origin);
    if (!sendHoursOpen(d.now ? d.now() : new Date())) return d.okJson({ ok: false, error: 'hours', stop: true }, origin);
    if (!(await d.templateApproved(env, map.template))) return d.okJson({ ok: false, error: 'not-approved', stop: true }, origin);
    const gid = String(b.guest_id || '').trim();
    const raw = await d.readSnapshot(env);
    const g = ((raw && raw.guests && raw.guests.values) || []).find(r => String((r || [])[2] || '').trim() === gid && String(r[28] || '').trim() === token);
    if (!g) return d.okJson({ ok: false, error: 'unknown-guest' }, origin);
    const phone = d.normPhone(g[4] || '');
    if (!/^\d{10,15}$/.test(phone)) return d.okJson({ ok: false, error: 'bad-phone', skip: true }, origin);
    const sk = `bsent:${token}:${gid}`;
    if (await env.RATE.get(sk)) return d.okJson({ ok: false, error: 'already-sent', skip: true }, origin);
    if (await env.RATE.get('optout:' + phone)) return d.okJson({ ok: false, error: 'optout', skip: true }, origin);
    if (await env.RATE.get(`wrong:${token}:${phone}`)) return d.okJson({ ok: false, error: 'wrong-number', skip: true }, origin);
    if (b.dry) return d.okJson({ ok: true, dry: true }, origin);
    await env.RATE.put(sk, new Date().toISOString(), { expirationTtl: 120 * 86400 });   /* before the send: a crash never means a second copy */
    const name = String(g[3] || '').trim() || 'אורח יקר';
    /* {{1}} = the guest's name; with the event's guest_name off, sendTemplate (guest-name.js) puts the neutral word */
    const res = await d.sendTemplate(env, phone, map.template, [name], '', 'he', 'guests', { token, wave: 'btnmap', name });
    if (res && res.held) { await env.RATE.delete(sk).catch(() => {}); return d.okJson({ ok: false, error: 'held', stop: true }, origin); }
    if (!res || !res.ok) { if (!(res && res.permanent)) await env.RATE.delete(sk).catch(() => {}); return d.okJson({ ok: false, error: (res && res.error) || 'send-failed' }, origin); }
    return d.okJson({ ok: true, sent: true }, origin);
  }
  let sent = 0; try { sent = ((await env.RATE.list({ prefix: `bsent:${token}:` })).keys || []).length; } catch {}
  return d.okJson({ ok: true, map, sent }, origin);
}

/* ── §5 the client's own buttons (custom invitation wording) ───────────────────
   customtmpl:<token>.buttons = the list the client sent with the wording. Called whenever the record's status changes:
   APPROVED → btnmap:<token> from the list (or the old custom map removed when the list has only house buttons);
   PENDING / REJECTED → nothing: the buttons that work today keep working. */
export async function onCustomTemplateStatus(env, token, rec, deps = {}) {
  try {
    if (!env || !env.RATE || !token || !rec || rec.status !== 'APPROVED' || !Array.isArray(rec.buttons)) return null;
    const m = mapFromButtons(rec.name, rec.buttons);
    if (m) { await env.RATE.put('btnmap:' + token, JSON.stringify(m)); }
    else {
      let cur = null; try { cur = JSON.parse((await env.RATE.get('btnmap:' + token)) || 'null'); } catch {}
      if (cur && cur.src === 'custom') await env.RATE.delete('btnmap:' + token);
    }
    if (deps.logEvent) await deps.logEvent(env, { area: 'מטא', action: m ? 'כפתורים אישיים הופעלו (הנוסח אושר)' : 'הנוסח אושר עם הכפתורים הרגילים', ok: true, token, ref: rec.name, detail: m ? m.choices.map(c => c.label).join(' · ') : '' }).catch(() => {});
    return m;
  } catch { return null; }
}

/* the template's BUTTONS component from a validated list (house buttons when none was sent) */
export function buttonsComponent(list) {
  const v = list ? validateButtons(list) : { buttons: DEFAULT_BUTTONS };
  if (v.error) return null;
  return { type: 'BUTTONS', buttons: v.buttons.map(b => ({ type: 'QUICK_REPLY', text: b.text })) };
}

/* POST /api/guest-choice {token, guest_id, choice:''|id} — the host sets a guest's choice by hand (the board's guest sheet).
   Only a choice whose meaning matches the guest's current answer is accepted (a coming choice for a coming guest).
   deps: { tokenRecord, deny, okJson, overBudget, readSnapshot, logEvent } */
export async function handleGuestChoice(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  const tok = String(b.token || '').trim();
  if (!/^[0-9a-f-]{36}$/.test(tok) || !(await d.tokenRecord(env, tok))) return d.deny(404, 'unknown-token', origin);
  if (await d.overBudget(env, 'rl:gchoice:' + tok, 200, 3600)) return d.deny(429, 'slow-down', origin);
  const map = await btnMapOf(env, tok);
  if (!map) return d.deny(404, 'no-choices', origin);
  const gid = String(b.guest_id || '').trim();
  const raw = await d.readSnapshot(env);
  const row = ((raw && raw.guests && raw.guests.values) || []).find(r => String((r || [])[2] || '').trim() === gid && String(r[28] || '').trim() === tok);
  if (!row) return d.deny(404, 'unknown-guest', origin);
  const choice = String(b.choice || '');
  const k = `bpart:${tok}:${gid}`;
  if (!choice) { await env.RATE.delete(k).catch(() => {}); return d.okJson({ ok: true, choice: '' }, origin); }
  const c = map.choices.find(x => x.id === choice);
  if (!c) return d.deny(400, 'bad-choice', origin);
  const rsvp = String(row[15] || '').trim();
  if (MEAN_OF[rsvp] !== c.mean) return d.okJson({ ok: false, error: 'answer-mismatch' }, origin);
  await putPart(env, tok, gid, { rsvp, choice }, 'manual');
  await d.logEvent(env, { area: 'לוח לקוח', action: 'המארח סימן בחירה לאורח', ok: true, token: tok, detail: `${String(row[3] || '').trim()}: ${c.label}` }).catch(() => {});
  return d.okJson({ ok: true, choice }, origin);
}
