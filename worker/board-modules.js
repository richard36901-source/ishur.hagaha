/* ============================================================================
   ishur.io · board-modules.js · the client board's module sections (28/11/2026)
   ----------------------------------------------------------------------------
   A "module" is a follow-up question that is ON for the event: shuttle, food,
   the client's own question (evsettings:<token>, event-settings.js) and the
   older single bus question (extraq:<token>, key 'bus'). The board shows one
   section per module, and the client (or the team) may set / clear a guest's
   answer by hand, or add a guest together with an answer.

   Answers live where the automatic ones already live, so WhatsApp, Shir and
   the board read one place:
     shuttle / food / custom → fqa:<token>:<guest_id>   (event-settings.js)
     shuttle, legacy event   → xqa:<token>:<phone>      (index.js)

   §1 pure (unit-tested) · §2 KV · §3 route POST /api/guest-answer
   ========================================================================== */

import { Q_LABEL, normQuestions, enabledSteps, answerMeta, cleanText, getSettings, shuttleLine } from './event-settings.js';

/* ── §1 pure ──────────────────────────────────────────────────────────────── */

export const YES = 'כן', NO = 'לא';

/* the modules that are on, in the order the board shows them */
export function moduleDefs(settings, extraq) {
  const q = normQuestions(settings && settings.questions);
  const out = [];
  for (const k of enabledSteps(settings)) {
    if (k === 'shuttle') out.push({ key: 'shuttle', kind: 'yn', label: Q_LABEL.shuttle, q: shuttleLine(q.shuttle), options: [YES, NO] });
    else if (k === 'food') out.push({ key: 'food', kind: 'choice', label: Q_LABEL.food, q: '', options: q.food.options.slice() });
    else if (k === 'custom') out.push({ key: 'custom', kind: 'text', label: Q_LABEL.custom, q: q.custom.q, options: q.custom.buttons.slice() });
  }
  /* the older bus question IS the event's shuttle module (answers in xqa:<token>:<phone>); it replaces the new one */
  const x = extraq && typeof extraq === 'object' && extraq.id && extraq.q ? extraq : null;
  if (x) {
    const d = { key: 'shuttle', kind: 'yn', label: String(x.label || 'הסעה').slice(0, 40), q: String(x.q || '').slice(0, 300), options: [YES, NO], legacy: true };
    const i = out.findIndex(o => o.key === 'shuttle');
    if (i >= 0) out[i] = d; else out.unshift(d);
  }
  return out;
}

/* A value typed or tapped on the board → { ok, value } ('' = clear the answer) or { ok:false, error }.
   Never a guess: a value outside the module's options is refused. */
export function normAnswer(def, value) {
  if (!def) return { ok: false, error: 'module-off' };
  if (value === null || value === undefined || value === '') return { ok: true, value: '' };
  if (typeof value !== 'string') return { ok: false, error: 'bad-answer' };
  const v = value.trim();
  if (!v) return { ok: true, value: '' };
  if (def.kind === 'text') { const t = cleanText(v, 300); return t ? { ok: true, value: t } : { ok: false, error: 'bad-answer' }; }
  return def.options.includes(v) ? { ok: true, value: v } : { ok: false, error: 'bad-answer' };
}

/* {key, value} from a request body, against the event's modules → { def, value } or { error } */
export function checkAnswer(defs, input) {
  const key = String((input && input.key) || '').trim();
  const def = (defs || []).find(d => d.key === key);
  if (!def) return { error: 'module-off' };
  const n = normAnswer(def, input.value);
  if (!n.ok) return { error: n.error };
  return { def, value: n.value };
}

/* ── §2 KV ────────────────────────────────────────────────────────────────── */

const FQ_KEYS = ['shuttle', 'food', 'custom'];
const digits = p => String(p || '').replace(/\D/g, '');

/* guest = { guest_id, phone (972…), name }. → the guest's answers after the write: {shuttle, food, custom, via} for
   the new questions, { shuttle } for the legacy one. value '' removes that one answer (the record goes when it is empty). */
export async function setModuleAnswer(env, token, guest, def, value, via = 'manual') {
  if (!env || !env.RATE || !token || !guest || !def) return null;
  const now = new Date().toISOString();
  if (def.legacy) {
    const ph = digits(guest.phone); if (!ph) return null;
    const k = `xqa:${token}:${ph}`;
    if (!value) { await env.RATE.delete(k); return { shuttle: '' }; }
    const name = String(guest.name || '').slice(0, 60);
    await env.RATE.put(k, JSON.stringify({ a: value, name, at: now, via }), { metadata: { a: value, name } });
    return { shuttle: value };
  }
  if (!guest.guest_id || !FQ_KEYS.includes(def.key)) return null;
  const k = `fqa:${token}:${guest.guest_id}`;
  let cur = {}; try { cur = JSON.parse((await env.RATE.get(k)) || '{}') || {}; } catch {}
  const next = { ...cur };
  if (value) next[def.key] = value; else delete next[def.key];
  if (!FQ_KEYS.some(x => next[x] !== undefined)) { await env.RATE.delete(k); return { shuttle: '', food: '', custom: '', via: '' }; }
  next.via = via; next.name = String(guest.name || cur.name || ''); next.at = now;
  await env.RATE.put(k, JSON.stringify(next), { metadata: answerMeta(next), expirationTtl: 400 * 86400 });
  const m = answerMeta(next);
  return { shuttle: m.s, food: m.f, custom: m.c, via: m.v };
}

/* the legacy bus answers by guest id: { guest_id: 'כן'|'לא' } (the keys are by phone) */
export async function legacyAnswersById(env, token, guests, normPhone = digits) {
  const out = {};
  if (!env || !env.RATE || !token) return out;
  const byPhone = new Map((guests || []).map(g => [normPhone(g.phone || ''), g]));
  let cursor;
  for (let i = 0; i < 20; i++) {
    const l = await env.RATE.list({ prefix: `xqa:${token}:`, cursor });
    for (const k of l.keys || []) {
      const a = (k.metadata || {}).a; const g = byPhone.get(k.name.split(':').pop());
      if (g && g.id && (a === YES || a === NO)) out[g.id] = a;
    }
    if (l.list_complete || !l.cursor) break;
    cursor = l.cursor;
  }
  return out;
}

/* the modules of one event, read from KV. extraQOf(env, token) is index.js's reader of extraq:<token>. */
export async function modulesOf(env, token, extraQOf) {
  const [s, x] = await Promise.all([getSettings(env, token).catch(() => null), extraQOf ? extraQOf(env, token).catch(() => null) : null]);
  return moduleDefs(s, x);
}

/* ── §3 route ─────────────────────────────────────────────────────────────
   POST /api/guest-answer { token, guest_id, key, value }   value '' = clear
     → 200 { ok:true, guest_id, key, value, answers }
     404 unknown-token / unknown-guest · 422 module-off / bad-answer · 429 slow-down
   deps: { okJson, deny, tokenRecord, overBudget, logEvent, guestOf(env, token, guest_id) → {guest_id, phone, name}|null,
           extraQOf(env, token), actor(request, body) → { label, staff } } */
export async function handleGuestAnswer(request, env, origin, deps) {
  let b = {};
  try { b = await request.json(); } catch { return deps.deny(400, 'bad-json', origin); }
  const tok = String(b.token || '').trim();
  if (!/^[0-9a-f-]{36}$/.test(tok) || !(await deps.tokenRecord(env, tok))) return deps.deny(404, 'unknown-token', origin);
  if (await deps.overBudget(env, 'rl:gans:' + tok, 300, 3600)) return deps.deny(429, 'slow-down', origin);
  const chk = checkAnswer(await modulesOf(env, tok, deps.extraQOf), b);
  if (chk.error) return deps.deny(422, chk.error, origin);
  const guest = await deps.guestOf(env, tok, String(b.guest_id || '').trim());
  if (!guest) return deps.deny(404, 'unknown-guest', origin);
  const answers = await setModuleAnswer(env, tok, guest, chk.def, chk.value, 'manual');
  if (!answers) return deps.deny(422, 'bad-answer', origin);
  const who = deps.actor ? await deps.actor(request, b).catch(() => null) : null;
  await deps.logEvent(env, { area: 'לוח לקוח', action: `${(who && who.label) || 'הלקוח'}: ${chk.value ? 'סימון ידני' : 'ניקוי תשובה'} · ${chk.def.label}`, ok: true, token: tok, phone: guest.phone,
    detail: `${guest.name || guest.guest_id}: ${chk.value || 'ללא תשובה'}` }).catch(() => {});
  return deps.okJson({ ok: true, guest_id: guest.guest_id, key: chk.def.key, value: chk.value, answers }, origin);
}
