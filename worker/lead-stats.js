/* ============================================================================
   ishur.io · lead-stats.js · lead analytics (05/12/2026)
   ----------------------------------------------------------------------------
   Richard: "which days leads mostly come in and which days they mostly close,
   including hours … for a lead: when it came in, how many calls we had with it,
   and how much time passed until it closed or moved to 'not relevant'."

   POST /api/lead-stats {admin_key, from?, to? (YYYY-MM-DD, Israel), source?, outcome? ('won'|'notwon')}
     The owner and the manager only (crew.js accessOf): names and phones are in the answer.
     READ-ONLY towards the outside: no monday request (the stored mirror of the
     board is read), no message, no call. Its only writes are its own caches.

   What each number is made of (all of it our own stored data):
     · the lead, when it came in, source, status   the mirror of the monday board (leads-sync.js mlb:*).
         Came in = the item's created_at. When the board's "נכנס לראשונה" date is an EARLIER day
         (the item was put into monday after the fact), that day is used and the hour is unknown.
     · when it closed / was lost                    in this order: the status log (lead-status-log.js,
         exact from the day it went live) → the payment time on our CRM row (closed_at, won only) →
         a status edit made from the leads screen (the lead's own timeline) → unknown.
         Unknown is never guessed: such a lead is left out of the time figures and counted as missing.
     · calls                                        the audit log, kind 'call': Noa's calls to leads and the
         reps' recorded calls, joined to the lead by normalised phone. Inbound calls are logged
         under OUR line and cannot be joined. "ניסינו להשיג" presses come from the lead's timeline.
     · WhatsApp each way, our first touch           the lead's timeline (crm:a:lead:L<phone>, the last 500 entries)

   KV (caches only; every one can be deleted and is rebuilt):
     lstat:calls:<YYYY-MM>  {days:{day:[[phone, ms, answered 0|1, 'lead'|'rep']…]}}  days that are over by two days and whose
                            audit read was complete, added once (the calls-totals.js pattern); at most MAX_BUILD per request
     lstat:live             {at, days}   today and yesterday, kept LIVE_TTL_S
     lstat:acts             {p:{phone:{at, wi, wo, o:[ms…], r:[ms…], st:[[ms, from, to]…]}}}  the timelines, at most ACT_BATCH re-read per request
   A request that could not finish the history says partial:true and what is pending; the page asks again.
   ========================================================================== */
import { normIl, sourceKind } from './leads.js';
import { rowFromAudit, AUDIT_START, dayList } from './calls-log.js';
import { boardLeads } from './leads-sync.js';
import { readStatusLog } from './lead-status-log.js';

export const WON = 'סגר';
export const NOT_RELEVANT = 'לא רלוונטי';
export const LOST = [NOT_RELEVANT, 'סגר במקום אחר'];
export const MAX_BUILD = 3, ACT_BATCH = 100, LIVE_TTL_S = 600, SEAL_AFTER_DAYS = 2, ACT_SWEEP_MS = 24 * 3600e3;
const K = { calls: 'lstat:calls:', live: 'lstat:live', acts: 'lstat:acts' };
const TZ = 'Asia/Jerusalem';
const ms = v => (typeof v === 'number' ? v : Date.parse(v || '') || 0);
const jparse = s => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const kvJson = async (env, k) => jparse(await env.RATE.get(k).catch(() => null));

/* ══ §1 pure: time ═════════════════════════════════════════════════════════ */
/* hourCycle h23, not hour12:false — the latter can print midnight as "24" */
const FMT = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', weekday: 'short', hourCycle: 'h23' });
const DOW = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
/* an instant → the Israel calendar day, hour 0–23 and weekday (0 = Sunday) it falls on, DST included */
export function ilParts(ts) {
  const p = {}; for (const x of FMT.formatToParts(new Date(ts))) p[x.type] = x.value;
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24, dow: DOW[p.weekday] };
}
/* 12:00 Israel time of a calendar day */
export function ilNoon(day) {
  const guess = Date.parse(day + 'T12:00:00Z');
  return Number.isFinite(guess) ? guess - (ilParts(guess).hour - 12) * 3600e3 : 0;
}
export function median(list) {
  const a = (list || []).filter(n => Number.isFinite(n)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
export function mean(list) {
  const a = (list || []).filter(n => Number.isFinite(n));
  return a.length ? a.reduce((s, n) => s + n, 0) / a.length : null;
}
export const outcomeKind = status => (status === WON ? 'won' : LOST.includes(status) ? 'lost' : 'open');   /* exact labels: "סגר במקום אחר" is not "סגר" */

/* ══ §1 pure: the pieces of one lead ═══════════════════════════════════════ */
/* when the lead came in → {ts, hour:true|false} | null */
export function arrivalOf(lead) {
  const c = ms(lead && lead.created_at), f = /^\d{4}-\d{2}-\d{2}$/.test(String((lead && lead.first_at) || '')) ? lead.first_at : '';
  if (c && f && f < ilParts(c).day) return { ts: ilNoon(f), hour: false };
  if (c) return { ts: c, hour: true };
  return f ? { ts: ilNoon(f), hour: false } : null;
}
/* the status log, oldest first, without the repeats (the webhook and the screen edit can both record one change) */
export function dedupeLog(entries) {
  const last = new Map(), out = [];
  for (const e of (entries || []).slice().sort((a, b) => a.at - b.at)) { if (last.get(e.i) === e.t) continue; last.set(e.i, e.t); out.push(e); }
  return out;
}
/* a lead's timeline (store.listActivities, any order) → the few facts we keep */
export function actsSummary(list, at = 0) {
  const s = { at, wi: 0, wo: 0, o: [], r: [], st: [] };
  for (const a of (list || []).slice().sort((x, y) => ms(x.at) - ms(y.at))) {
    const t = ms(a.at); if (!t) continue;
    if (a.kind === 'wa_in') s.wi++;
    else if (a.kind === 'wa_out') { if (a.meta && a.meta.ok === false) continue; s.wo++; if (s.o.length < 40) s.o.push(t); }
    else if (a.kind === 'reach' && a.dir === 'out') { if (a.meta && a.meta.state === 'repeat') continue; s.r.push(t); }
    else if (a.kind === 'status') { const m = /סטטוס: ([^→·]*)→([^·]*)/.exec(String(a.text || '')); if (m) s.st.push([t, m[1].trim(), m[2].trim()]); }
  }
  return s;
}
/* when the lead reached the status it has now → {at, src, approx} | null (never a guess) */
export function endOf(lead, { log = [], crm = null, acts = null } = {}) {
  const st = String((lead && lead.status) || ''), kind = outcomeKind(st);
  if (kind === 'open') return null;
  for (let i = log.length - 1; i >= 0; i--) if (log[i].t === st) return { at: log[i].at, src: 'log', approx: !!log[i].x };
  if (kind === 'won' && crm && ms(crm.closed_at)) return { at: ms(crm.closed_at), src: 'payment', approx: false };
  const s = acts && acts.st ? acts.st.filter(x => x[2] === st).pop() : null;
  return s ? { at: s[0], src: 'screen', approx: false } : null;
}
/* audit 'call' records of one day → the compact rows we keep: lead and rep calls only, phone normalised */
export function callRows(records) {
  const out = [];
  for (const rec of records || []) {
    if (!rec || String(rec.area || '') === 'בקרה') continue;   /* the quality pass writes notes about a call, not calls */
    const r = rowFromAudit(rec);
    if (r.kind !== 'lead' && r.kind !== 'rep') continue;
    const p = normIl(r.phone); if (!/^972\d{8,9}$/.test(p) || !r.ts) continue;
    out.push([p, r.ts, r.state === 'done' ? 1 : 0, r.kind]);
  }
  return out;
}
export function callsByPhone(rows) {
  const m = new Map();
  for (const r of rows || []) { const p = normIl(r[0]); if (!m.has(p)) m.set(p, []); m.get(p).push(r); }
  for (const l of m.values()) l.sort((a, b) => a[1] - b[1]);
  return m;
}
/* everything the table shows for one lead */
export function factsOf(lead, { log = [], crm = null, acts = null, calls = [] } = {}) {
  const arr = arrivalOf(lead), end = endOf(lead, { log, crm, acts }), kind = outcomeKind(String(lead.status || ''));
  const until = end ? end.at : Infinity;   /* "how many calls until it closed": what came after the close is not counted */
  const cl = calls.filter(c => c[1] <= until), reach = ((acts && acts.r) || []).filter(t => t <= until);
  let first = null, firstKind = '';
  if (arr && arr.hour) {
    const cand = [[((acts && acts.o) || []).find(t => t >= arr.ts), 'wa'], [(calls.find(c => c[1] >= arr.ts) || [])[1], 'call'], [((acts && acts.r) || []).find(t => t >= arr.ts), 'reach']];
    for (const [t, k] of cand) if (t && (first === null || t < first)) { first = t; firstKind = k; }
  }
  return {
    id: String(lead.id || ''), name: String(lead.name || ''), phone: String(lead.phone || ''), source: String(lead.source || ''), sk: sourceKind(lead.source),
    status: String(lead.status || ''), kind, at: arr ? arr.ts : 0, hour: !!(arr && arr.hour),
    calls: cl.length, answered: cl.filter(c => c[2]).length, reach: reach.length, wa_in: acts ? acts.wi : null, wa_out: acts ? acts.wo : null,
    first_ms: first !== null && arr ? first - arr.ts : null, first_kind: firstKind,
    end_at: end ? end.at : 0, end_src: end ? end.src : '', end_approx: !!(end && (end.approx || !(arr && arr.hour))),
    dur_ms: end && arr ? Math.max(0, end.at - arr.ts) : null,
  };
}

/* ══ §1 pure: the screen's numbers ═════════════════════════════════════════ */
const grid = () => ({ cells: Array.from({ length: 7 }, () => Array(24).fill(0)), dow: Array(7).fill(0), hour: Array(24).fill(0), n: 0, no_hour: 0 });
function mark(g, ts, hourKnown) {
  const p = ilParts(ts); g.dow[p.dow]++; g.n++;
  if (hourKnown) { g.cells[p.dow][p.hour]++; g.hour[p.hour]++; } else g.no_hour++;
}
const best = list => { let b = -1, v = 0; list.forEach((n, i) => { if (n > v) { v = n; b = i; } }); return b < 0 ? null : { i: b, n: v }; };
const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : null);
/* rows (factsOf) + the filters → summary cards, the two heat grids, the source list, the table */
export function aggregate(rows, { from = '', to = '', source = '', outcome = '' } = {}) {
  const ok = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
  const dated = (rows || []).filter(r => r.at), undated = (rows || []).length - dated.length;
  const inRange = dated.filter(r => { const d = ilParts(r.at).day; return (!ok(from) || d >= from) && (!ok(to) || d <= to); });
  const srcN = new Map(); for (const r of inRange) srcN.set(r.sk, (srcN.get(r.sk) || 0) + 1);
  const set = inRange.filter(r => (!source || r.sk === source) && (outcome === 'won' ? r.kind === 'won' : outcome === 'notwon' ? r.kind !== 'won' : true));
  const won = set.filter(r => r.kind === 'won'), lost = set.filter(r => r.kind === 'lost'), nr = set.filter(r => r.status === NOT_RELEVANT);
  const arrivals = grid(), closings = grid();
  for (const r of set) mark(arrivals, r.at, r.hour);
  for (const r of won) if (r.end_at) mark(closings, r.end_at, true);
  const durWon = won.filter(r => r.dur_ms !== null).map(r => r.dur_ms), durLost = lost.filter(r => r.dur_ms !== null).map(r => r.dur_ms);
  const fr = set.filter(r => r.first_ms !== null && r.first_ms >= 0).map(r => r.first_ms);
  const tries = r => r.calls + r.reach;
  return {
    summary: {
      leads: set.length, won: won.length, won_pct: pct(won.length, set.length), lost: lost.length, lost_pct: pct(lost.length, set.length),
      not_relevant: nr.length, not_relevant_pct: pct(nr.length, set.length), open: set.length - won.length - lost.length,
      close_median_ms: median(durWon), close_avg_ms: mean(durWon), close_known: durWon.length,
      lost_median_ms: median(durLost), lost_known: durLost.length,
      first_median_ms: median(fr), first_known: fr.length,
      calls_per_won: mean(won.map(tries)), calls_per_lost: mean(lost.map(tries)),
      best_arr_dow: best(arrivals.dow), best_arr_hour: best(arrivals.hour), best_won_dow: best(closings.dow), best_won_hour: best(closings.hour),
    },
    arrivals, closings, undated,
    sources: [...srcN.entries()].map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n || a.k.localeCompare(b.k, 'he')),
    rows: set.slice().sort((a, b) => b.at - a.at),
  };
}

/* ══ §2 I/O: the two caches ════════════════════════════════════════════════ */
const addDays = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
async function readCallDay(env, d, day) {
  const k = day.replace(/-/g, '');
  let res = null; try { res = await d.auditQueryEx(env, { from: k, to: k, kind: 'call', limit: 20000 }); } catch { res = null; }
  if (!res || res.truncated || res.failed) return null;
  return callRows(res.items);
}
/* → { rows, pending:[days still to build], failed:[days whose read was not complete] } */
export async function loadCalls(env, d, now = Date.now()) {
  const today = ilParts(now).day, sealTo = addDays(today, -SEAL_AFTER_DAYS);
  const months = new Set(dayList(AUDIT_START, today).map(x => x.slice(0, 7)));
  const docs = {}; await Promise.all([...months].map(async m => { docs[m] = (await kvJson(env, K.calls + m)) || { days: {} }; if (!docs[m].days) docs[m].days = {}; }));
  const missing = dayList(AUDIT_START, sealTo).filter(day => !docs[day.slice(0, 7)].days[day]);   /* newest first */
  const failed = [], dirty = new Set();
  for (const day of missing.slice(0, MAX_BUILD)) {
    const rows = await readCallDay(env, d, day);
    if (rows === null) { failed.push(day); continue; }
    docs[day.slice(0, 7)].days[day] = rows; dirty.add(day.slice(0, 7));
  }
  for (const m of dirty) await env.RATE.put(K.calls + m, JSON.stringify(docs[m])).catch(() => {});
  let live = await kvJson(env, K.live);
  if (!live || !live.days || now - (live.at || 0) > LIVE_TTL_S * 1000 || live.today !== today) {
    const days = {}; let whole = true;
    for (const day of dayList(addDays(sealTo, 1), today)) { const rows = await readCallDay(env, d, day); if (rows === null) { whole = false; failed.push(day); } else days[day] = rows; }
    live = { at: now, today, days };
    if (whole) await env.RATE.put(K.live, JSON.stringify(live), { expirationTtl: LIVE_TTL_S }).catch(() => {});
  }
  const rows = [];
  for (const m of Object.values(docs)) for (const l of Object.values(m.days)) rows.push(...l);
  for (const l of Object.values(live.days)) rows.push(...l);
  return { rows, pending: missing.filter(day => !docs[day.slice(0, 7)].days[day]), failed };
}
/* the timelines of these phones, from the cache; the stale ones are re-read, newest leads first, ACT_BATCH per request */
export async function loadActs(env, store, leads, crmBy, now = Date.now()) {
  const cache = (await kvJson(env, K.acts)) || { p: {} }; if (!cache.p) cache.p = {};
  if (!store) return { by: cache.p, pending: 0 };
  const stale = leads.filter(l => l.phone).filter(l => { const e = cache.p[l.phone], c = crmBy.get(l.phone); return !e || now - e.at > ACT_SWEEP_MS || (c && Math.max(ms(c.updated_at), ms(c.last_inbound_at), ms(c.last_outbound_at)) > e.at); })
    .sort((a, b) => ms(b.created_at) - ms(a.created_at));
  const batch = stale.slice(0, ACT_BATCH); let done = 0;
  for (let i = 0; i < batch.length; i += 25) {
    await Promise.all(batch.slice(i, i + 25).map(async l => {
      try { cache.p[l.phone] = actsSummary(await store.listActivities('lead', 'L' + l.phone, { limit: 500 }), now); done++; } catch { /* stays stale, read again next time */ }
    }));
  }
  if (done) {
    const keep = new Set(leads.map(l => l.phone)); for (const p of Object.keys(cache.p)) if (!keep.has(p)) delete cache.p[p];
    await env.RATE.put(K.acts, JSON.stringify(cache)).catch(() => {});
  }
  return { by: cache.p, pending: stale.length - done };
}

/* ══ §2 the route ══════════════════════════════════════════════════════════ */
/* d: { okJson, deny, isAdmin, access (crew.js accessOf), auditQueryEx, store(env) → the CRM store | null, now? } */
export async function handleLeadStats(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!b || typeof b !== 'object' || !d.isAdmin(env, b.admin_key)) return d.deny(403, 'bad-admin-key', origin);
  if (!env.RATE) return d.deny(503, 'kv-not-bound', origin);
  /* isAdmin() is true for every signed-in person: names and phones are for the owner and the manager */
  const acc = await d.access(request, env, b.admin_key);
  if (!acc || !acc.lead) return d.deny(403, 'not-allowed', origin);
  const now = d.now || Date.now();
  const board = await boardLeads(env, now);
  const store = d.store ? d.store(env) : null;
  let crm = []; try { crm = store ? await store.all('leads') : []; } catch { crm = []; }
  const crmBy = new Map(crm.filter(r => r && r.phone).map(r => [r.phone, r]));
  const [slog, calls, acts] = await Promise.all([readStatusLog(env), loadCalls(env, d, now), loadActs(env, store, board.items, crmBy, now)]);
  const logBy = new Map(); for (const e of dedupeLog(slog.entries)) { if (!logBy.has(e.i)) logBy.set(e.i, []); logBy.get(e.i).push(e); }
  const callBy = callsByPhone(calls.rows);
  const rows = board.items.map(l => factsOf(l, { log: logBy.get(String(l.item_id)) || [], crm: crmBy.get(l.phone) || null, acts: (l.phone && acts.by[l.phone]) || null, calls: (l.phone && callBy.get(l.phone)) || [] }));
  const f = { from: String(b.from || ''), to: String(b.to || ''), source: String(b.source || ''), outcome: String(b.outcome || '') };
  const out = aggregate(rows, f);
  const closed = out.rows.filter(r => r.kind !== 'open');
  return d.okJson({ ok: true, now, today: ilParts(now).day, filters: f, ...out,
    coverage: { total: rows.length, synced_at: board.at || 0, log_since: slog.since, calls_since: AUDIT_START, ended: closed.length, ended_known: closed.filter(r => r.end_at).length,
      ended_by: { log: closed.filter(r => r.end_src === 'log').length, payment: closed.filter(r => r.end_src === 'payment').length, screen: closed.filter(r => r.end_src === 'screen').length } },
    partial: calls.pending.length > 0 || acts.pending > 0, pending: { call_days: calls.pending.length, timelines: acts.pending, failed_days: calls.failed.length } }, origin);
}
