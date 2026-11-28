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

const PARTS = new Set(['kotel', 'restaurant', 'both']);

/* the words people type, made comparable: bidi marks, emoji/punctuation, extra spaces, and the gendered/plural
   forms of מגיע (מגיעה, מגיעים, מגיע/ה) */
export function normBtnText(s) {
  return String(s == null ? '' : s)
    .replace(/[‎‏‪-‮⁦-⁩]/g, '')
    .replace(/[\p{Extended_Pictographic}️]/gu, ' ')
    .replace(/[!.,?׃:;"'()\-–]/g, ' ')
    .replace(/מגיע\/ה|מגיעה|מגיעים|מגיעות/g, 'מגיע')
    .replace(/\s+/g, ' ').trim();
}

/* a stored record, validated. null when unusable. */
export function normBtnMap(rec) {
  if (!rec || typeof rec !== 'object' || !rec.buttons || typeof rec.buttons !== 'object') return null;
  const buttons = {};
  for (const [text, v] of Object.entries(rec.buttons)) {
    const t = String(text || '').trim();
    if (!t || [...t].length > 25 || !v) continue;   /* WhatsApp quick reply: 25 characters */
    const rsvp = v.rsvp === 'לא מגיע' ? 'לא מגיע' : v.rsvp === 'מגיע' ? 'מגיע' : '';
    if (!rsvp) continue;
    const part = rsvp === 'מגיע' && PARTS.has(v.part) ? v.part : null;
    buttons[t] = { rsvp, part };
  }
  if (!Object.keys(buttons).length) return null;
  const labels = {};
  for (const k of PARTS) labels[k] = String((rec.labels && rec.labels[k]) || '').slice(0, 30);
  return { template: String(rec.template || ''), labels, buttons };
}

/* the meaning of one inbound text on this event: {rsvp, part} | null (not one of the event's buttons) */
export function btnAnswerOf(map, text) {
  const m = normBtnMap(map);
  const t = normBtnText(text);
  if (!m || !t) return null;
  for (const [k, v] of Object.entries(m.buttons)) if (normBtnText(k) === t) return { rsvp: v.rsvp, part: v.part };
  return null;
}

/* counts for the board: confirmed guests by part, in records and in seats, plus the confirmed who never chose */
export function partCounts(guests, answers) {
  const out = { kotel: { n: 0, seats: 0 }, restaurant: { n: 0, seats: 0 }, both: { n: 0, seats: 0 }, none: { n: 0, seats: 0 } };
  for (const g of guests || []) {
    if (!g || g.status !== 'confirmed') continue;
    const p = (answers && g.id && answers[g.id]) || '';
    const b = out[PARTS.has(p) ? p : 'none'];
    b.n++; b.seats += Number(g.seats) || 1;
  }
  return out;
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

export async function putPart(env, token, guestId, hit, via = 'whatsapp') {
  if (!env.RATE || !token || !guestId || !hit) return null;
  const k = `bpart:${token}:${guestId}`;
  const part = hit.rsvp === 'מגיע' ? (hit.part || '') : '';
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
    if (deps.logEvent) await deps.logEvent(env, { area: 'ווצאפ', action: `כפתור של האירוע${keep ? ' (מאושר, הכמות נשמרה)' : ''}: ${hit.rsvp}${hit.part ? ' · ' + (map.labels[hit.part] || hit.part) : ''}`, ok: true, token: guest.token, detail: guest.name || '' }).catch(() => {});
    if (keep) return { kind: 'part', outcome: 'מגיע', party: guest.party, reply: partThanks(map.labels[hit.part] || '') };
    return { kind: 'rsvp', outcome: hit.rsvp };
  } catch { return null; }
}

/* ── §4 admin route ──────────────────────────────────────────────────────────
   POST /api/btnmap {admin_key, token, action}
     'get'                       → { map, sent }
     'set', map:{…}              → stores btnmap:<token> (validated)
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
