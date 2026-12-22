/* ============================================================================
   ishur.io · calls-totals.js · the numbers above the calls log (Richard 28/11)
   ----------------------------------------------------------------------------
   "אני רוצה למעלה סך דקות שיחה - היום - השבוע - החודש - בכל הזמנים", and on every
   row what the call cost us in ₪.

   POST /api/calls-totals { admin_key, fresh? }
     → { ok, today, periods: { today, week, month, all } , partial, pending, since, at, sources }
     one period = { from, to, calls, answered, seconds, minutes, cost_ils, cost_rows_ils, complete }
     Over ALL calls, whatever the page has loaded or filtered.
       · calls / answered / seconds: the audit log, kind 'call' (the Retell call_analyzed
         webhook, index.js), one IL day per read. The quality-control rows (area 'בקרה',
         callqa.js) are notes about a call, not calls, and are left out.
       · cost_ils: the per-day Retell usage rows shircost:<day> (USD cents: the webhook plus
         the cost sync that fills calls whose webhook never came) × USD_ILS / 100 — the rows
         /api/cost-log and the money page read (shir_cost_usd_cents). The Telnyx leg is not in it.
       · cost_rows_ils: the sum of the per-call ₪ in the audit rows, for comparison only.
     The audit log begins on AUDIT_START (22/10/2026): "כל הזמנים" means since then.
     Periods are IL calendar days: today · the last 7 days (the same "week" the ops call
     centre and this page's default range use) · this calendar month · since AUDIT_START.

   KV: callagg:days = { day → {calls, answered, sec, cost} } — ONE key for every day that is OVER BY TWO DAYS and
   whose audit read was complete (not truncated, nothing failed); a day is added once, never today or yesterday
   (late webhooks, the QA pass). A request builds at most MAX_BUILD missing days (newest first) and says
   partial:true with what is still pending; the page asks again. A complete answer is kept for ANSWER_TTL_S
   (callagg:answer) and in this isolate. An uncached rebuild therefore costs: 1 get (the sealed days), 2 audit
   day reads (today, yesterday), the shircost: prefix read, and 1 put only when a day was sealed.

   POST /api/call-link { admin_key, id, days? } → { ok, url, expires }
     the link a client can open without signing in: audit.recordingLink — /rec/<id>?e=&s=,
     signed with the admin key, expiring (7 days here, 30 at most). Nothing new is stored.

   callView(row): what the list shows for one call — the result as one key of the ops call
   centre's vocabulary (ops-calls.js mapOutcome), its Hebrew words, the party size when the
   call recorded one, and cost_ils (null when the call has no stored cost: the page shows "—").
   ========================================================================== */
import { AUDIT_START, rowFromAudit, dayList } from './calls-log.js';
import { mapOutcome, OUTCOMES } from './ops-calls.js';
import { NO_FX, fxInfo } from './fx.js';   /* 22/12 the Bank of Israel rate of each day */

export const MAX_BUILD = 6;
export const ANSWER_TTL_S = 600;
export const SEAL_AFTER_DAYS = 2;
export const LINK_DAYS = 7;
const AGG_TTL = 400 * 86400;
const ANSWER_KEY = 'callagg:answer';
export const DAYS_KEY = 'callagg:days';
const addDays = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
let mem = null;   /* { at, today, text } */
export function _resetMem() { mem = null; }

/* ── pure ───────────────────────────────────────────────────────────────── */
export const mmss = s => { s = Math.max(0, Math.round(Number(s) || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

/* one row of the calls log → what the list shows */
export function callView(row) {
  const r = row || {};
  let key = mapOutcome({ outcome: r.outcome, answer: r.answer, disconnection: r.disconnection, duration_s: r.duration_s, state: r.state });
  let he = OUTCOMES[key];
  const party = Math.max(0, Math.round(Number(r.party) || 0));
  if (key === 'coming' && party > 0) he = 'מגיע ' + party;
  if (key === 'answered' && r.review) { key = 'review'; he = 'לבדיקה'; }
  /* 28/11 a human rep's call (rep-calls.js) has no RSVP answer: the pill says what happened, in the row's own words
     ('שיחה', 'לא ענה', 'תפוס', 'הספק דחה את השיחה'…), never "נענתה בלי תשובה" */
  if (r.kind === 'rep') { key = r.state === 'failed' ? 'failed' : r.state === 'done' ? 'answered' : 'no_answer'; he = r.state === 'done' ? 'שיחה' : String(r.answer || OUTCOMES[key]); }
  /* the row's cost is ₪ by the Bank of Israel rate of the call's day (calls-log rowFromAudit). The old sheet tab holds another unit: no ₪ shown for it. */
  const cost = Number(r.cost) || 0;
  return { result: key, result_he: he, party, cost_ils: r.src !== 'sheet' && cost > 0 ? r2(cost) : null, duration: mmss(r.duration_s) };
}

/* is this audit record a call (and not a note about one) */
/* 28/11: a human rep's recorded call (rep-calls.js, data.kind 'rep') is in the list but NOT in these tiles: they are the AI agents'
   minutes and Retell cost (shircost:), and a rep's Telnyx-only call would inflate the minutes against a cost that does not hold it. */
export const isCallRecord = r => !!r && r.kind !== 'note' && String(r.area || '') !== 'בקרה' && !(r.data && r.data.kind === 'rep');

/* audit records of ONE day → the day's aggregate */
/* (the end-of-call webhook writes one row per call id — seenOnce 'shirdone:end:' in index.js — the id guard is a second belt) */
export function aggregateDay(records, day) {
  const a = { calls: 0, answered: 0, sec: 0, cost: 0 }, seen = new Set();   /* cost: the rows' STORED ₪ (written at the old flat rate, today's rows too); sumPeriods prices it by the day's rate */
  for (const rec of records || []) {
    if (!isCallRecord(rec)) continue;
    const row = rowFromAudit(rec);
    if (day && row.day !== day) continue;
    if (row.id) { if (seen.has(row.id)) continue; seen.add(row.id); }   /* one call id is one call, however many rows carry it */
    a.calls++; a.sec += Math.max(0, Number(row.duration_s) || 0); a.cost += Number(row.cost) || 0;
    if (row.state === 'done') a.answered++;
  }
  a.cost = r2(a.cost);
  return a;
}

export function periodsOf(today, start = AUDIT_START) {
  const clamp = d => (d < start ? start : d);
  return { today: [today, today], week: [clamp(addDays(today, -6)), today], month: [clamp(today.slice(0, 7) + '-01'), today], all: [start, today] };
}

/* aggs: {day → aggregate | undefined (not built yet)}; usdCents: {day → Retell usage, USD cents}; fx: the fx.js view.
   Each day's USD is priced by that day's rate. A day aggregate keeps the rows' stored ₪ (written at the old flat rate): turned back to USD by that rate, then priced by the day. */
export function sumPeriods(aggs, usdCents, today, start = AUDIT_START, fx = NO_FX) {
  if (!fx || typeof fx.rate !== 'function') fx = NO_FX;
  const out = {};
  for (const [name, [from, to]] of Object.entries(periodsOf(today, start))) {
    const p = { from, to, calls: 0, answered: 0, seconds: 0, minutes: 0, cost_ils: 0, cost_rows_ils: 0, complete: true };
    let ils = 0;
    for (const d of dayList(from, to)) {
      const a = aggs[d];
      if (!a) { p.complete = false; continue; }
      p.calls += a.calls; p.answered += a.answered; p.seconds += a.sec; p.cost_rows_ils += fx.unbake(a.cost, d);
      ils += fx.ils((Number(usdCents && usdCents[d]) || 0) / 100, d);
    }
    p.minutes = Math.round(p.seconds / 6) / 10;
    p.cost_ils = r2(ils); p.cost_rows_ils = r2(p.cost_rows_ils);
    out[name] = p;
  }
  return out;
}

/* ── the builder ────────────────────────────────────────────────────────────
   deps: { ilDate(), auditQueryEx(env, q) → {items, truncated, failed}, kvPrefix(env, prefix) → {day: value} } */
export async function buildTotals(env, deps, { maxBuild = MAX_BUILD, start = AUDIT_START } = {}) {
  const today = deps.ilDate();
  const days = dayList(start, today);   /* newest first */
  const sealBefore = addDays(today, -(SEAL_AFTER_DAYS - 1));   /* a day < this may be sealed */
  const aggs = {};
  const kv = env && env.RATE;
  try { const v = kv ? await kv.get(DAYS_KEY) : null; const o = v ? JSON.parse(v) : null;
    if (o && typeof o === 'object') for (const d of days) if (d < sealBefore && o[d] && typeof o[d].calls === 'number') aggs[d] = o[d]; } catch {}
  const sealed = { ...aggs }; let dirty = false;
  let built = 0, pending = 0, cut = 0;
  for (const d of days) {
    if (aggs[d]) continue;
    const live = d >= sealBefore;
    if (!live && built >= maxBuild) { pending++; continue; }
    const k = d.replace(/-/g, '');
    let res = null;
    try { res = await deps.auditQueryEx(env, { from: k, to: k, kind: 'call', limit: 20000 }); } catch { res = null; }
    if (!live) built++;
    if (!res) { cut++; continue; }
    const whole = !res.truncated && !res.failed;
    if (!whole && !live) { cut++; continue; }   /* an under-read past day is not a number: try again next time */
    if (!whole) cut++;
    aggs[d] = aggregateDay(res.items, d);
    if (!live) { sealed[d] = aggs[d]; dirty = true; }
  }
  if (dirty && kv) { try { await kv.put(DAYS_KEY, JSON.stringify(sealed), { expirationTtl: AGG_TTL }); } catch {} }
  let usdCents = {};
  try { const all = await deps.kvPrefix(env, 'shircost:'); for (const [d, v] of Object.entries(all || {})) if (d >= start && d <= today) usdCents[d] = Number(v) || 0; } catch { usdCents = {}; }
  const fx = deps.fx ? await deps.fx(env, today).catch(() => NO_FX) : NO_FX, fxi = fxInfo(fx, today);
  const periods = sumPeriods(aggs, usdCents, today, start, fx);
  return { ok: true, today, since: start, usd_ils: fxi.usd_ils, fx: fxi, periods, partial: pending > 0 || cut > 0, pending: pending + cut, at: new Date().toISOString(),
    sources: { minutes: 'audit kind call, one IL day per read', cost: 'shircost:<day> (Retell usage, USD cents) / 100 × ' + (fx.fallback ? 'the flat fallback ' + fxi.usd_ils + ' (Bank of Israel table not read)' : 'the Bank of Israel rate of that day') } };
}

/* ── routes ─────────────────────────────────────────────────────────────── */
export async function handleCallsTotals(request, env, origin, deps) {
  let b = {}; try { b = await request.json(); } catch { return deps.deny(400, 'bad-json', origin); }
  if (!deps.isAdmin(env, b.admin_key)) return deps.deny(403, 'bad-admin-key', origin);
  const today = deps.ilDate(), now = Date.now();
  if (!b.fresh) {
    if (mem && mem.today === today && now - mem.at < ANSWER_TTL_S * 1000) return deps.okJson({ ...JSON.parse(mem.text), cached: true }, origin);
    try {
      const v = env.RATE ? await env.RATE.get(ANSWER_KEY) : null; const o = v ? JSON.parse(v) : null;
      if (o && o.today === today && now - Date.parse(o.at) < ANSWER_TTL_S * 1000) { mem = { at: Date.parse(o.at), today, text: v }; return deps.okJson({ ...o, cached: true }, origin); }
    } catch {}
  }
  const out = await buildTotals(env, deps);
  if (!out.partial) {   /* a partial answer is never kept */
    const text = JSON.stringify(out); mem = { at: now, today, text };
    try { if (env.RATE) await env.RATE.put(ANSWER_KEY, text, { expirationTtl: ANSWER_TTL_S }); } catch {}
  }
  return deps.okJson(out, origin);
}

/* deps: { isAdmin, okJson, deny, recordingLink(env, id, days), logEvent?(env, row) } */
export async function handleCallLink(request, env, origin, deps) {
  let b = {}; try { b = await request.json(); } catch { return deps.deny(400, 'bad-json', origin); }
  if (!deps.isAdmin(env, b.admin_key)) return deps.deny(403, 'bad-admin-key', origin);
  const id = String(b.id || '');
  if (!/^[A-Za-z0-9_]{8,80}$/.test(id)) return deps.deny(400, 'bad-id', origin);
  const meta = env.RATE ? await env.RATE.get('recmeta:' + id).catch(() => null) : null;
  let m = null; try { m = meta ? JSON.parse(meta) : null; } catch {}
  if (!m || !(Number(m.bytes) > 0)) return deps.deny(404, 'no-recording', origin);
  const days = Math.max(1, Math.min(30, Math.round(Number(b.days) || LINK_DAYS)));
  const url = await deps.recordingLink(env, id, days);
  const exp = Number((/[?&]e=(\d+)/.exec(url) || [])[1]) || (Date.now() + days * 864e5);
  if (deps.logEvent) await deps.logEvent(env, { area: 'אדמין', action: 'קישור להקלטת שיחה לשיתוף', ok: true, token: String(m.token || ''), detail: `${id} · ${days} ימים` }).catch(() => {});
  return deps.okJson({ ok: true, url, days, expires: new Date(exp).toISOString() }, origin);
}
