/* ============================================================================
   ishur.io · cc.js · the call centre: an agent's availability and her clock (24/12/2026)
   ----------------------------------------------------------------------------
   Richard 23/12: a bar in the leads row. The agent turns "זמינה" on and off by hand,
   sees the number her calls are sent to (she cannot change it: it is the phone on her
   caller:<phone> record, set by an admin), and sees two clocks: time connected, and time
   in calls. Richard gets one Slack line on every on and off.

   ONE store, no second copy: "available" IS the open shift of callers.js
   (callshift:<phone>), closed shifts are callshiftlog:<month>:<phone>:<in>.
   Talk time is counted where a call is written to the log (rep-calls finalize, and the
   inbound module): cctalk:<phone>:<YYYY-MM-DD> = {s, n}.

   Pay (Richard: not for all the connected time; talk time plus a margin before and after
   each call for writing the update). The margin is HIS number: KV ccset:pay_margin_min (minutes).
   Until he sets it, the bar shows the two raw figures and no "paid" figure.

   Auto-off: an agent who is still "זמינה" when the answer hours end (Sun–Thu 18:00) is
   turned off at that minute, so the clock does not run through the night. She can turn
   it on again by hand outside the hours (the inbound module then sends callers to her).
   KV ccset:auto_off = 'off' disables it.

   POST /api/cc {admin_key, action}
     me     → {ok, me: null | {name, phone (masked), on, since, today, month, margin_min}}
     avail  {on: bool} → the same shape, after the change
     live   (manager) → {inbound, configured, calls: [...]}      the calls that are up now
     listen {id} (manager) → rings HER phone and joins it to the call, silent
     inbound {on: bool} (manager, or the bare admin key) → the switch of the incoming calls (KV ccset:inbound)
     board · history · routing · set · supervise · transcript · transcribe (manager) → cc-board.js
   §1 pure (unit-tested in test/cc.test.mjs) · §2 I/O
   ========================================================================== */
import { clock, closeShift, ilMonth, MAX_SHIFT_MS, normEmail, logShift } from './callers.js';

const pj = v => { try { return JSON.parse(v); } catch { return null; } };
export const ANSWER_HOURS = { days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu'], from: 10 * 60 + 30, to: 18 * 60 };

/* ── §1 pure ─────────────────────────────────────────────────────────────── */
export const ilDay = (ts = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(ts));
export const maskPhone = p => String(p || '').replace(/^972/, '0').replace(/^(\d{3})\d+(\d{2})$/, '$1•••••$2');
export function ilParts(ts = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ts)).map(x => [x.type, x.value]));
  return { weekday: p.weekday, min: Number(p.hour) * 60 + Number(p.minute) };
}
/* inside the answer hours: Sun–Thu 10:30–18:00, Israel time */
export function inHours(ts = Date.now(), H = ANSWER_HOURS) { const { weekday, min } = ilParts(ts); return H.days.includes(weekday) && min >= H.from && min < H.to; }
/* the UTC ms of a given Israel wall-clock minute on the Israel day of `ts` (DST-safe: found by stepping from the day's own offset) */
export function ilAt(ts, minuteOfDay) {
  const { min } = ilParts(ts);
  const sec = new Date(ts).getUTCSeconds(), ms = new Date(ts).getUTCMilliseconds();
  return ts - (min - minuteOfDay) * 60e3 - sec * 1e3 - ms;
}
/* how much of [a, b) falls on the Israel day of `now` */
export function overlapToday(a, b, now = Date.now()) {
  const start = ilAt(now, 0), end = start + 86400e3;
  return Math.max(0, Math.min(b, end) - Math.max(a, start));
}
/* shifts: [{in, out}] closed ones of this month; open: {in} | null */
export function connected(shifts, open, now = Date.now()) {
  let today = 0, month = 0;
  for (const s of shifts || []) { const c = closeShift(s.in, s.out); month += c.ms; today += overlapToday(c.in, c.out, now); }
  if (open && open.in) { const out = Math.min(now, Number(open.in) + MAX_SHIFT_MS); month += Math.max(0, out - open.in); today += overlapToday(open.in, out, now); }
  return { today_ms: today, month_ms: month };
}
/* days: {'YYYY-MM-DD': {s, n}} of one month */
export function talk(days, now = Date.now()) {
  const d = ilDay(now); let s = 0, n = 0;
  for (const v of Object.values(days || {})) { s += Number(v && v.s) || 0; n += Number(v && v.n) || 0; }
  const t = (days || {})[d] || {};
  return { today_s: Number(t.s) || 0, today_n: Number(t.n) || 0, month_s: s, month_n: n };
}
/* paid seconds = talk + margin minutes before AND after each call. null margin = Richard has not set it. */
export function paid(talkS, calls, marginMin) {
  const m = Number(marginMin);
  if (!(m >= 0) || marginMin === '' || marginMin == null) return null;
  return Math.round(talkS + calls * 2 * m * 60);
}
/* the minute an open shift must be closed at by the auto-off, or 0: it started inside (or before) today's hours and they have ended */
export function autoOffAt(openIn, now = Date.now(), H = ANSWER_HOURS) {
  if (!openIn) return 0;
  const { weekday, min } = ilParts(now);
  if (!H.days.includes(weekday) || min < H.to) return 0;
  const end = ilAt(now, H.to);
  return openIn < end ? end : 0;                 /* turned on after the hours ended: hers to turn off */
}
const hm = ts => new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ts));

/* ── §2 I/O ─────────────────────────────────────────────────────────────── */
export async function agentOf(env, email) {
  const e = normEmail(email); if (!e || !env.RATE) return null;
  const page = await env.RATE.list({ prefix: 'caller:', limit: 1000 }).catch(() => null);
  for (const k of (page && page.keys) || []) {
    const rec = pj(await env.RATE.get(k.name).catch(() => null)), phone = k.name.slice('caller:'.length);
    if (rec && rec.active !== false && normEmail(rec.email) === e && /^9725\d{8}$/.test(phone)) return { phone, name: String(rec.name || '').slice(0, 40), email: e };
  }
  return null;
}
export async function addTalk(env, phone, seconds, now = Date.now()) {
  const s = Math.max(0, Math.round(Number(seconds) || 0)); if (!env.RATE || !/^9725\d{8}$/.test(String(phone || ''))) return;
  const k = `cctalk:${phone}:${ilDay(now)}`, cur = pj(await env.RATE.get(k).catch(() => null)) || { s: 0, n: 0 };
  const next = { s: (Number(cur.s) || 0) + s, n: (Number(cur.n) || 0) + 1 };
  await env.RATE.put(k, JSON.stringify(next), { expirationTtl: 3 * 365 * 86400, metadata: next }).catch(() => {});
  await addStat(env, phone, { sec: s }, now);
}
/* 29/12 the manager's board (cc-board.js): what cctalk does not hold. ccstat:<phone>:<day> = {miss, max, last}:
   calls that reached her and did not become a conversation, her longest call (seconds), the end of her last call. */
export async function addStat(env, phone, { sec = 0, miss = 0 } = {}, now = Date.now()) {
  if (!env.RATE || !/^9725\d{8}$/.test(String(phone || ''))) return;
  const k = `ccstat:${phone}:${ilDay(now)}`, cur = pj(await env.RATE.get(k).catch(() => null)) || {};
  const next = { miss: (Number(cur.miss) || 0) + (miss ? 1 : 0), max: Math.max(Number(cur.max) || 0, Math.round(Number(sec) || 0)), last: sec ? now : Number(cur.last) || 0 };
  await env.RATE.put(k, JSON.stringify(next), { expirationTtl: 3 * 365 * 86400, metadata: next }).catch(() => {});
}
/* an incoming call nobody took (missed, or a voicemail): ccmiss:<day> = {n} */
export async function addCentreMiss(env, now = Date.now()) {
  if (!env.RATE) return;
  const k = 'ccmiss:' + ilDay(now), cur = pj(await env.RATE.get(k).catch(() => null)) || {};
  await env.RATE.put(k, JSON.stringify({ n: (Number(cur.n) || 0) + 1 }), { expirationTtl: 3 * 365 * 86400 }).catch(() => {});
}
async function talkDays(env, phone, month) {
  const out = {}, page = await env.RATE.list({ prefix: `cctalk:${phone}:${month}`, limit: 100 }).catch(() => null);
  await Promise.all(((page && page.keys) || []).map(async k => { const v = pj(await env.RATE.get(k.name).catch(() => null)); if (v) out[k.name.split(':')[2]] = v; }));
  return out;
}
async function shiftsOf(env, phone, month) {
  const page = await env.RATE.list({ prefix: `callshiftlog:${month}:${phone}:`, limit: 1000 }).catch(() => null);
  return ((page && page.keys) || []).map(k => ({ in: Number((k.metadata || {}).in) || 0, out: Number((k.metadata || {}).out) || 0 })).filter(s => s.in);
}
export async function stateOf(env, agent, d = {}, now = Date.now(), fresh = {}) {
  const month = ilMonth(now);
  const open = fresh.open !== undefined ? fresh.open : pj(await env.RATE.get('callshift:' + agent.phone).catch(() => null));
  const shifts = await shiftsOf(env, agent.phone, month);
  for (const s of fresh.shifts || []) if (!shifts.some(x => x.in === s.in)) shifts.push(s);
  const c = connected(shifts, open, now), t = talk(await talkDays(env, agent.phone, month), now);
  const mv = await env.RATE.get('ccset:pay_margin_min').catch(() => null);
  const margin = mv == null || mv === '' ? null : mv;
  return { name: agent.name, phone: maskPhone(agent.phone), on: !!(open && open.in), since: (open && open.in) || 0, in_hours: inHours(now),
    today: { connected_ms: c.today_ms, talk_s: t.today_s, calls: t.today_n, paid_s: paid(t.today_s, t.today_n, margin) },
    month: { connected_ms: c.month_ms, talk_s: t.month_s, calls: t.month_n, paid_s: paid(t.month_s, t.month_n, margin) },
    margin_min: margin === null || margin === '' ? null : Number(margin) };
}
export async function handleCc(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!d.isAdmin(env, b.admin_key || request.headers.get('x-admin-key') || '')) return d.deny(403, 'bad-admin-key', origin);
  if (!env.RATE) return d.deny(503, 'kv-not-bound', origin);
  const now = d.now ? d.now() : Date.now();
  const who = normEmail(request.headers.get('x-ishur-user') || '');
  const agent = who ? await agentOf(env, who) : null;
  const action = String(b.action || 'me');
  if (action === 'me') return d.okJson({ ok: true, me: agent ? await stateOf(env, agent, d, now) : null }, origin);
  if (action === 'avail') {
    if (!agent) return d.okJson({ ok: false, error: 'not-an-agent', he: 'אין לך מספר רשום במוקד. מנהל מוסיף אותו בעמוד המוקד.' }, origin);
    const on = b.on === true;
    const r = await clock(env, agent.phone, on, who, now);
    const changed = on ? !r.already : !!r.closed;
    if (changed) {
      const mins = r.closed ? Math.round(r.closed.ms / 60e3) : 0;
      if (d.slackPost) await d.slackPost(env, on ? `🟢 *${agent.name} זמינה לשיחות* · ${hm(now)} · שיחות מופנות אל ${maskPhone(agent.phone)}` : `⚪️ *${agent.name} לא זמינה לשיחות* · ${hm(now)} · הייתה מחוברת ${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')} שעות`,
        { oneoff: true, important: true }).catch(() => {});
      if (d.logEvent) await d.logEvent(env, { area: 'מוקד', action: `${agent.name} ${on ? 'הדליקה' : 'כיבתה'} זמינות לשיחות`, ok: true, detail: who }).catch(() => {});
    }
    /* 29/12 the board tells "בהפסקה" (she turned herself off inside the answer hours today) from "לא במשמרת" */
    if (changed) { if (on) await env.RATE.delete('ccoff:' + agent.phone).catch(() => {}); else await env.RATE.put('ccoff:' + agent.phone, JSON.stringify({ at: now }), { expirationTtl: 86400 }).catch(() => {}); }
    const fresh = on ? { open: { in: r.in } } : { open: null, shifts: r.closed ? [{ in: r.closed.in, out: r.closed.out }] : [] };
    return d.okJson({ ok: true, changed, me: await stateOf(env, agent, d, now, fresh) }, origin);
  }
  /* the rest is for a manager: the live calls, listening in, and the switch of the incoming calls. A bare admin key (no person) may switch, never listen. */
  const roles = who && d.rolesOf ? await d.rolesOf(env, who).catch(() => []) : [];
  const lead = roles.includes('admin') || roles.includes('dev') || roles.includes('owner');
  if (who && !lead) return d.okJson({ ok: false, error: 'admin-only', he: 'רק מנהל יכול לעשות את זה.' }, origin);
  /* 29/12 the manager's page "מוקד אנושי" (cc-board.js): board, history, routing, switches, listen / whisper, transcript */
  if (d.board) { const r = await d.board(env, action, b, { agent, who, now, d }); if (r) return d.okJson(r, origin); }
  /* 24/12 the paid margin around each call (minutes before + after): Richard's number. Empty = no "to pay" figure is shown. */
  if (action === 'margin') {
    const raw = String(b.minutes == null ? '' : b.minutes).trim(), n = Number(raw);
    if (raw !== '' && !(Number.isFinite(n) && n >= 0 && n <= 30)) return d.okJson({ ok: false, error: 'bad-minutes', he: 'מספר דקות בין 0 ל-30.' }, origin);
    if (raw === '') await env.RATE.delete('ccset:pay_margin_min'); else await env.RATE.put('ccset:pay_margin_min', String(n));
    return d.okJson({ ok: true, changed: true, margin_min: raw === '' ? null : n }, origin);
  }
  if (action === 'live') return d.okJson({ ok: true, inbound: d.inboundOn ? await d.inboundOn(env) : false, configured: d.configured ? d.configured(env) : false, calls: d.live ? await d.live(env) : [], margin_min: await env.RATE.get('ccset:pay_margin_min').then(v => (v == null || v === '' ? null : Number(v))).catch(() => null) }, origin);
  if (action === 'listen') {
    if (!agent) return d.okJson({ ok: false, error: 'no-phone', he: 'אין לך מספר נייד רשום במוקד. להוסיף אותו בעמוד המוקד.' }, origin);
    const r = d.listen ? await d.listen(env, String(b.id || ''), agent.phone) : { ok: false, error: 'not-wired' };
    if (d.logEvent) await d.logEvent(env, { area: 'מוקד', action: `${agent.name} ביקש/ה להאזין לשיחה חיה`, ok: !!r.ok, review: true, detail: String(b.id || '') }).catch(() => {});
    return d.okJson(r, origin);
  }
  if (action === 'inbound') {
    const on = b.on === true;
    if (on && d.configured && !d.configured(env)) return d.okJson({ ok: false, error: 'not-configured', he: 'המוקד לא הוגדר עד הסוף (מספר, אפליקציית שיחות, הודעות קוליות).' }, origin);
    await env.RATE.put('ccset:inbound', on ? 'on' : 'off');
    if (d.slackPost) await d.slackPost(env, `🎛️ *שיחות נכנסות למוקד* ${on ? 'הופעלו' : 'כובו'}${who ? ' · ' + who : ''}`, { oneoff: true, important: true }).catch(() => {});
    return d.okJson({ ok: true, changed: true, inbound: on }, origin);
  }
  return d.deny(400, 'unknown-action', origin);
}
/* every 10 minutes: an agent still available after the answer hours ended is turned off at the hour's end */
export async function ccAutoOff(env, d = {}, now = Date.now()) {
  if (!env || !env.RATE) return { ok: false };
  if ((await env.RATE.get('ccset:auto_off').catch(() => null)) === 'off') return { ok: true, off: true, closed: 0 };
  const page = await env.RATE.list({ prefix: 'callshift:', limit: 1000 }).catch(() => null);
  let closed = 0;
  for (const k of (page && page.keys) || []) {
    const phone = k.name.slice('callshift:'.length), cur = pj(await env.RATE.get(k.name).catch(() => null));
    const at = autoOffAt(cur && cur.in, now); if (!at) continue;
    const s = closeShift(cur.in, at);
    await logShift(env, phone, s.in, s.out, 'auto-hours'); await env.RATE.delete(k.name).catch(() => {}); closed++;
    const rec = pj(await env.RATE.get('caller:' + phone).catch(() => null));
    if (d.slackPost) await d.slackPost(env, `⚪️ *${(rec && rec.name) || maskPhone(phone)} לא זמינה לשיחות* · כובה אוטומטית בסוף שעות המענה (18:00)`, { oneoff: true, important: true }).catch(() => {});
  }
  return { ok: true, closed };
}
