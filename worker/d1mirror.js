/* ============================================================================
   ishur.io · d1mirror.js · the sheet mirrored into Cloudflare D1 (26/11/2026)
   ----------------------------------------------------------------------------
   Richard 26/11: move ishur.io off the Google Sheet onto a real database,
   cheaply (the KV bill was $100). docs/D1-PLAN.md has the phases. This file
   is PHASE 1: D1 is a faithful MIRROR of the three snapshot tabs (events,
   guests, leads). NOTHING reads from it in production.

   · mirrorAfterRefresh(env, raw) — called by snapshot.js refresh() with the
     sheet exactly as Google/Make returned it (before the KV overlay patches
     are applied). It copies the rows synchronously, then upserts only the
     rows whose hash changed. Unchanged rows cost no D1 write; an unchanged
     tab costs no D1 read either (a per-isolate whole-tab hash).
   · reconcile(env, raw, deps) — the nightly full pass: hashes re-read from
     D1 (not the memo), every changed row written, rows gone from the sheet
     soft-deleted, then row counts sheet vs D1 posted to Slack.
   · handleD1Mirror — POST /api/d1-mirror (admin) {action: status|sync|reconcile}.
     Staging has no crons, so this is how the mirror is driven there.

   Off unless BOTH hold: the D1 binding DB exists (staging: ishur-staging,
   production since gate 1, 31/12: ishur-main) and KV cfg:d1_mirror =
   {"value":"on"}. Without DB nothing here touches KV.
   With DB and the flag off (the production default): one KV read of the flag
   per isolate per 5 minutes, and NOTHING else: no D1 query, no copy of the
   rows, no extra sheet read by the nightly cron. The hand routes sync and
   reconcile are the one exception: an admin runs them on purpose.
   An "on" answer is memoised 60 s, so turning the flag off takes at most 60 s
   per isolate; turning it on takes at most 5 minutes.

   Scale (gate 1, measured in test/d1mirror-scale.test.mjs on 11,100 guests):
   an upsert binds 38 (guests) / 57 (events) / 32 (leads) values, D1 allows
   100; a batch is 100 statements and counts as ONE query toward the
   per-invocation cap; a refresh writes at most 3,000 rows, a full pass 20,000.
   A D1 failure of any kind (throw, reject, hang) never reaches the snapshot
   reader: the refresh waits at most 2 s and returns the sheet as read.

   Row keys (stable across row moves; sheet position is NOT in the hash):
     events  token (col B)                    fallback row:<i>
     guests  guest id (col C)                 fallback np:<token>:<phone>, then row:<i>
     leads   phone (col C, digits)            fallback row:<i>
   A key seen twice in one tab gets #2, #3… in sheet order, so the counts
   reconcile exactly; the duplicates are reported.

   Deletes are SOFT (deleted_at). A tab that is missing, empty, or shrank to
   under half of what D1 holds (when D1 holds > 20 rows) deletes nothing and
   reports 'delete-guard' — a broken read must never wipe the mirror.
   ========================================================================== */

import { dualNightly, dualStatus } from './d1write.js';
export const FLAG_KEY = 'cfg:d1_mirror';
const FLAG_MEMO_MS = 60e3;                  /* an ON answer: the off switch takes effect within a minute */
const FLAG_OFF_MEMO_MS = 300e3;             /* an OFF answer: one KV read per isolate per 5 minutes (a snapshot is 5 minutes old at most) */
export const MAX_WRITES_PER_PASS = 3000;   /* statements; a first backfill finishes over two refreshes */
const BATCH = 100;                          /* statements per db.batch() (one query toward the 1,000/invocation cap) */
const REFRESH_WAIT_MS = 2000;               /* the snapshot reader never waits longer than this for the mirror */

const letters = i => { let s = '', n = i + 1; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(97 + m) + s; n = Math.floor((n - 1) / 26); } return s; };

/* index → [column, type]. Unnamed columns keep their sheet letter (c_g = column G). */
const NAMED = {
  events: { 1: 'token', 2: 'client', 3: 'phone', 4: 'venue', 5: 'occasion', 6: 'event_date', 7: 'paid', 27: 'cancelled', 31: 'plan', 32: 'tier',
    33: 'style', 34: 'hosts', 36: 'event_time', 37: 'city', 38: 'address', 39: 'send_date_1', 40: 'send_date_2', 41: 'send_date_3' },
  guests: { 2: 'guest_id', 3: 'name', 4: 'phone', 5: ['invited', 'INTEGER'], 8: 'sent', 13: ['party', 'INTEGER'], 15: 'rsvp', 21: 'call_status',
    22: 'call_answer', 24: 'notes', 25: 'last_change', 28: 'token', 29: ['tries', 'INTEGER'], 30: 'table_no' },
  leads: { 1: 'name', 2: 'phone', 3: 'email' },
};
const WIDTH = { events: 51, guests: 32, leads: 26 };   /* A:AY · A:AF · A:Z (gsheets.js SNAPSHOT_RANGES) */
export const TABLES = ['events', 'guests', 'leads'];

export function columnsOf(tab) {
  const out = [];
  for (let i = 0; i < WIDTH[tab]; i++) {
    const n = NAMED[tab][i];
    const [name, type] = Array.isArray(n) ? n : [n || 'c_' + letters(i), 'TEXT'];
    out.push({ i, name, type });
  }
  return out;
}
const COLS = Object.fromEntries(TABLES.map(t => [t, columnsOf(t)]));

/* ── pure helpers ─────────────────────────────────────────────────────── */
const cell = v => (v == null ? '' : String(v));
/* Google drops trailing empty cells, so the same row arrives at different lengths: normalise them away */
export function normRow(r) {
  const a = (Array.isArray(r) ? r : []).map(cell);
  while (a.length && a[a.length - 1] === '') a.pop();
  return a;
}
const digits = s => String(s || '').replace(/\D/g, '');
export function keyOf(tab, row, i) {
  const t = s => String(s || '').trim();
  if (tab === 'events') return t(row[1]) || 'row:' + i;
  if (tab === 'guests') return t(row[2]) || (t(row[28]) && digits(row[4]) ? `np:${t(row[28])}:${digits(row[4])}` : 'row:' + i);
  return digits(row[2]) || 'row:' + i;
}
/* 31/12 gate 1: the row hash is a synchronous 64-bit hash (cyrb, two 32-bit lanes), not SHA-1. Measured on 11,100 guest
   rows: 11,100 awaited crypto.subtle digests took 0.2–1.3 s on EVERY refresh that saw a change, which is most of the 2 s
   the snapshot reader waits; this takes about 10 ms. It only decides "did this row change", it protects nothing.
   'c1:' marks the version: rows stored with the old SHA-1 are rewritten once by the first pass after the deploy. */
export function rowHash(text) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 'c1:' + (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}
const toInt = v => { const s = String(v || '').trim(); return /^-?\d+$/.test(s) ? Number(s) : null; };

/* values[] of one tab → [{key, row, raw, i}] with duplicate keys suffixed; dupes = how many were suffixed */
export function keyedRows(tab, values) {
  const seen = new Map(); const out = []; let dupes = 0;
  (values || []).forEach((r, i) => {
    const row = normRow(r);
    if (!row.length) return;   /* a fully empty line is not a row */
    let k = keyOf(tab, row, i);
    const n = (seen.get(k) || 0) + 1; seen.set(k, n);
    if (n > 1) { k = k + '#' + n; dupes++; }
    out.push({ key: k, row, i });
  });
  return { rows: out, dupes };
}

function upsertSql(tab) {
  const cols = COLS[tab].map(c => c.name);
  const all = ['key', ...cols, 'sheet_row', 'raw', 'hash', 'updated_at'];
  const set = [...cols, 'sheet_row', 'raw', 'hash', 'updated_at'].map(c => `${c}=excluded.${c}`).join(', ');
  return `INSERT INTO ${tab} (${all.join(', ')}, first_seen) VALUES (${all.map(() => '?').join(', ')}, ?) ON CONFLICT(key) DO UPDATE SET ${set}, deleted_at=NULL WHERE ${tab}.hash IS NOT excluded.hash OR ${tab}.deleted_at IS NOT NULL`;   /* 31/12: a row another isolate already wrote costs no row written */
}
function upsertArgs(tab, r, hash, now) {
  const vals = COLS[tab].map(c => { const v = r.row[c.i] == null ? '' : r.row[c.i]; return c.type === 'INTEGER' ? toInt(v) : v; });
  return [r.key, ...vals, r.i + 2, JSON.stringify(r.row), hash, now, now];
}

/* ── per-isolate memo, keyed by the D1 binding (each test db is fresh) ── */
const MEMO = new WeakMap();
function memoOf(env) {
  let m = MEMO.get(env.DB);
  if (!m) { m = { flag: null, flagAt: 0, tabHash: {}, hashes: {} }; MEMO.set(env.DB, m); }
  return m;
}
export function _resetD1Memo(env) { if (env && env.DB) MEMO.delete(env.DB); }

export async function mirrorOn(env) {
  if (!env || !env.DB || !env.RATE) return false;
  const m = memoOf(env);
  if (m.flag !== null && Date.now() - m.flagAt < (m.flag ? FLAG_MEMO_MS : FLAG_OFF_MEMO_MS)) return m.flag;
  let on = false;
  try { const v = JSON.parse((await env.RATE.get(FLAG_KEY)) || 'null'); on = !!v && (v.value === 'on' || v.value === true); } catch { on = false; }
  m.flag = on; m.flagAt = Date.now();
  return on;
}

async function loadHashes(env, tab) {
  const r = await env.DB.prepare(`SELECT key, hash, deleted_at FROM ${tab}`).all();
  const map = new Map();
  for (const x of (r && r.results) || []) map.set(x.key, { hash: x.hash, deleted: !!x.deleted_at });
  return map;
}
async function runBatches(env, stmts) {
  for (let i = 0; i < stmts.length; i += BATCH) await env.DB.batch(stmts.slice(i, i + BATCH));
}

/* one tab: diff against the stored hashes, upsert the changed rows, soft-delete the vanished ones */
async function mirrorTab(env, tab, values, { force = false, now, budget }) {
  const m = memoOf(env);
  const res = { tab, sheet: 0, upserted: 0, deleted: 0, unchanged: 0, dupes: 0, capped: false, guard: '' };
  if (!Array.isArray(values)) { res.guard = 'tab-missing'; return res; }
  const { rows, dupes } = keyedRows(tab, values);
  res.sheet = rows.length; res.dupes = dupes;
  const tabHash = rowHash(JSON.stringify(rows.map(r => [r.key, r.row])));
  if (!force && m.tabHash[tab] === tabHash) { res.unchanged = rows.length; res.skippedTab = true; return res; }
  const stored = (!force && m.hashes[tab]) || await loadHashes(env, tab);
  const sql = upsertSql(tab); const stmts = []; const written = [];
  for (const r of rows) {
    const h = rowHash(JSON.stringify(r.row));
    const s = stored.get(r.key);
    if (s && s.hash === h && !s.deleted) { res.unchanged++; continue; }
    if (budget.left <= 0) { res.capped = true; break; }
    stmts.push(env.DB.prepare(sql).bind(...upsertArgs(tab, r, h, now))); written.push([r.key, h]);
    budget.left--;
  }
  /* deletes: only on a full, plausible read */
  const live = [...stored.entries()].filter(([, v]) => !v.deleted).map(([k]) => k);
  const inSheet = new Set(rows.map(r => r.key));
  const gone = live.filter(k => !inSheet.has(k));
  const delStmts = [];
  if (gone.length) {
    if (!rows.length || (live.length > 20 && rows.length < live.length / 2)) res.guard = 'delete-guard';
    else for (const k of gone) {
      if (budget.left <= 0) { res.capped = true; break; }
      delStmts.push(env.DB.prepare(`UPDATE ${tab} SET deleted_at=? WHERE key=? AND deleted_at IS NULL`).bind(now, k)); budget.left--;
    }
  }
  await runBatches(env, [...stmts, ...delStmts]);
  res.upserted = stmts.length; res.deleted = delStmts.length;
  /* the memo only learns what D1 now holds */
  for (const [k, h] of written) stored.set(k, { hash: h, deleted: false });
  for (const st of delStmts.length ? gone.slice(0, delStmts.length) : []) { const v = stored.get(st); if (v) v.deleted = true; }
  m.hashes[tab] = stored;
  if (!res.capped && !res.guard) m.tabHash[tab] = tabHash; else delete m.tabHash[tab];
  return res;
}

/* the whole pass over a snapshot. Never throws. */
export async function mirrorSnapshot(env, raw, { force = false, now = new Date().toISOString(), maxWrites = MAX_WRITES_PER_PASS } = {}) {
  const t0 = Date.now();
  if (!env || !env.DB) return { ok: false, skipped: 'no-db' };
  if (!raw || typeof raw !== 'object') return { ok: false, skipped: 'no-snapshot' };
  const budget = { left: maxWrites }; const tabs = {};
  try {
    for (const tab of TABLES) tabs[tab] = await mirrorTab(env, tab, raw[tab] && raw[tab].values, { force, now, budget });
  } catch (e) {
    MEMO.delete(env.DB);   /* the memo may be ahead of D1 now: start the next pass from D1 */
    return { ok: false, error: String((e && e.message) || e).slice(0, 300), tabs, ms: Date.now() - t0 };
  }
  const changed = TABLES.reduce((n, t) => n + tabs[t].upserted + tabs[t].deleted, 0);
  const out = { ok: true, changed, tabs, ms: Date.now() - t0 };
  if (changed || force) {
    try {   /* the run log is a convenience: a D1 that throws here (even synchronously) must not turn a finished pass into an error */
      await env.DB.prepare('INSERT INTO mirror_runs (at, kind, upserted, deleted, ms, note) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(now, force ? 'full' : 'refresh', TABLES.reduce((n, t) => n + tabs[t].upserted, 0), TABLES.reduce((n, t) => n + tabs[t].deleted, 0), out.ms,
          JSON.stringify(Object.fromEntries(TABLES.map(t => [t, { sheet: tabs[t].sheet, dupes: tabs[t].dupes, guard: tabs[t].guard, capped: tabs[t].capped }])))).run();
    } catch {}
  }
  return out;
}

/* a deep copy of the three tabs' values, taken synchronously (the caller mutates raw right after) */
export function copyTabs(raw) {
  const out = {};
  for (const t of TABLES) { const v = raw && raw[t] && raw[t].values; if (Array.isArray(v)) out[t] = { values: v.map(r => (Array.isArray(r) ? r.slice() : [])) }; }
  return out;
}

/* snapshot.js refresh() hook. Without DB it returns before touching anything. With DB and the flag off it reads the
   flag (memoised) and returns: the rows are copied only when the mirror is on. The caller changes `raw` as soon as this
   returns, so the copy is taken before the first D1 call and never after the 2 s wait has given up. */
export async function mirrorAfterRefresh(env, raw, { waitMs = REFRESH_WAIT_MS } = {}) {
  if (!env || !env.DB) return null;
  let late = false;
  const work = (async () => {
    if (!(await mirrorOn(env)) || late) return null;
    return mirrorSnapshot(env, copyTabs(raw));
  })().catch(() => null);
  let timer;
  const wait = new Promise(r => { timer = setTimeout(() => { late = true; r({ ok: false, waiting: true }); }, waitMs); });
  try { return await Promise.race([work, wait]); } finally { clearTimeout(timer); }
}

/* row counts, sheet vs D1 (live rows only) */
export async function counts(env, raw) {
  const out = {};
  for (const t of TABLES) {
    let r = null; try { r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE deleted_at IS NULL`).first(); } catch {}
    const sheet = raw && raw[t] && Array.isArray(raw[t].values) ? keyedRows(t, raw[t].values).rows.length : null;
    out[t] = { sheet, d1: r ? Number(r.n) : null, match: sheet !== null && r ? Number(r.n) === sheet : false };
  }
  return out;
}

export function reconcileText(rep) {
  const line = t => { const c = rep.counts[t], b = rep.before ? rep.before[t] : null, x = rep.mirror.tabs ? rep.mirror.tabs[t] : null;
    return `${c.match && (!b || b.match) ? '✅' : '⚠️'} ${t}: גיליון ${c.sheet ?? '—'} · D1 לפני ${b ? b.d1 ?? '—' : '—'} · אחרי ${c.d1 ?? '—'}` + (x ? ` · נכתבו ${x.upserted} · נמחקו ${x.deleted}` + (x.dupes ? ` · כפולים ${x.dupes}` : '') + (x.guard ? ` · ${x.guard}` : '') : ''); };
  return `🗄️ *מראת D1 · בדיקת לילה*\n${TABLES.map(line).join('\n')}` + (rep.mirror.ok ? '' : `\nהמעבר נכשל: ${rep.mirror.error || rep.mirror.skipped || ''}`);
}

/* When is a night a problem (and worth a Slack line)? '' = clean enough.
   · the pass failed, or a count does not match after it        → always
   · a count did not match BEFORE the pass                      → the incremental path lost or kept a row
   · drift above DRIFT_ALERT rows                               → the incremental path is behind
   The threshold: the nightly read is a fresh one, and D1 was written from a read that can be 5 minutes older in another
   isolate (gate-1 note). Real volume is about 8,000 changed guest rows a day over a 10-hour day = 13 a minute, so 5
   minutes is about 65 rows. 100 leaves room for that and is still under 1% of the 12,180 rows. */
export const DRIFT_ALERT = 100;
export function reconcileProblem(rep) {
  if (!rep || !rep.mirror || !rep.mirror.ok) return 'failed';
  if (!rep.ok) return 'count-mismatch';
  if (rep.before && TABLES.some(t => !rep.before[t].match)) return 'count-mismatch-before';
  if (rep.drift > DRIFT_ALERT) return 'drift';
  return '';
}

/* the nightly full pass + counts → Slack. deps.slackPost(env, text, opts) injected (tests, index.js). */
export async function reconcile(env, raw, deps = {}) {
  if (!env || !env.DB) return { ok: false, skipped: 'no-db' };
  if (!deps.ignoreFlag && !(await mirrorOn(env))) return { ok: false, skipped: 'off' };
  if (!raw) return { ok: false, skipped: 'no-snapshot' };
  const copy = copyTabs(raw);
  /* before = what the incremental path left (the real check); after = once the full pass has healed it */
  const before = await counts(env, copy);
  const mirror = await mirrorSnapshot(env, copy, { force: true, maxWrites: deps.maxWrites || 20000 });
  const c = await counts(env, copy);
  const drift = TABLES.reduce((n, t) => n + ((mirror.tabs && mirror.tabs[t]) ? mirror.tabs[t].upserted + mirror.tabs[t].deleted : 0), 0);
  const rep = { ok: mirror.ok && TABLES.every(t => c[t].match), clean: mirror.ok && drift === 0 && TABLES.every(t => before[t].match), drift, mirror, before, counts: c };
  rep.problem = reconcileProblem(rep);
  /* 31/12 gate evidence: the verdict of every reconcile is kept in D1 itself (status shows the last 10 runs), so "a week of clean nights" can be read back */
  try {
    await env.DB.prepare('INSERT INTO mirror_runs (at, kind, upserted, deleted, ms, note) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(new Date().toISOString(), 'reconcile', 0, 0, mirror.ms || 0, JSON.stringify({ ok: rep.ok, clean: rep.clean, drift, problem: rep.problem, before: Object.fromEntries(TABLES.map(t => [t, [before[t].sheet, before[t].d1]])), after: Object.fromEntries(TABLES.map(t => [t, [c[t].sheet, c[t].d1]])) })).run();
  } catch {}
  /* 31/12 gate 2, part A (Richard: a line only when something is wrong): the nightly job passes onlyProblems, so a clean
     night stays in mirror_runs / status and Slack hears nothing. A hand run from the route still answers with its line. */
  rep.posted = false;
  if (deps.slackPost && !deps.quiet && (!deps.onlyProblems || rep.problem)) { try { await deps.slackPost(env, reconcileText(rep), { oneoff: true }); rep.posted = true; } catch {} }
  return rep;
}

/* the 19:00 UTC cron. The flag is read BEFORE the snapshot, so a bound-but-off Worker (production until the lead turns
   the mirror on) does no sheet read and no D1 query here. 'probe' = a fresh read of the sheet: the refresh hook mirrors
   it first, so the "before" counts measure the incremental path on current data. Never throws. */
export async function reconcileNightly(env, deps = {}) {
  /* a night that could not be checked at all is a problem too: before part A every night posted, so silence meant "broken" */
  const say = async why => { try { if (deps.slackPost) await deps.slackPost(env, `🗄️ *מראת D1 · בדיקת לילה*\nהבדיקה לא רצה: ${why}`, { oneoff: true }); } catch {} };
  try {
    if (!env || !env.DB) return { ok: false, skipped: 'no-db' };
    if (!(await mirrorOn(env))) return { ok: false, skipped: 'off' };
    const raw = await deps.readSnapshot(env, 'probe').catch(() => null) || await deps.readSnapshot(env, 'background').catch(() => null);
    if (!raw) { await say('הגיליון לא נקרא'); return { ok: false, skipped: 'no-snapshot', posted: true }; }
    const rep = await reconcile(env, raw, { slackPost: deps.slackPost, onlyProblems: true });
    /* 31/12 gate 2: with cfg:d1_dual on, the sample diff of the dual-written families runs after the mirror was healed.
       Off = one memoised flag read, no query, no new column touched (production may not have migration 0002 yet). */
    const dual = await dualNightly(env, raw, { slackPost: deps.slackPost, now: deps.now });
    if (dual && !dual.skipped) rep.dual = dual;
    return rep;
  } catch (e) { const error = String((e && e.message) || e).slice(0, 300); await say('שגיאה'); return { ok: false, error, posted: true }; }
}

export async function status(env) {
  const bound = !!(env && env.DB);
  if (!bound) return { ok: true, bound: false };
  const flag = await mirrorOn(env);
  const c = {};
  for (const t of TABLES) { const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE deleted_at IS NULL`).first().catch(() => null); c[t] = r ? Number(r.n) : null; }
  const runs = await env.DB.prepare('SELECT at, kind, upserted, deleted, ms, note FROM mirror_runs ORDER BY id DESC LIMIT 10').all().catch(() => null);
  /* the last 14 reconcile verdicts (the nightly job and the hand runs): the evidence for gate 2 */
  const rec = await env.DB.prepare("SELECT at, note FROM mirror_runs WHERE kind = 'reconcile' ORDER BY id DESC LIMIT 14").all().catch(() => null);
  return { ok: true, bound, flag, counts: c, runs: (runs && runs.results) || [], reconciles: (rec && rec.results) || [] };
}

/* POST /api/d1-mirror {admin_key, action:'status'|'sync'|'reconcile'}
   status    → {ok, bound, flag, counts:{events,guests,leads}, runs:[{at,kind,upserted,deleted,ms,note}]}
   sync      → {ok, changed, tabs:{<tab>:{sheet,upserted,deleted,unchanged,dupes,capped,guard}}, ms}   (works with the flag off: a hand-run)
   reconcile → {ok, clean, drift, mirror, before:{<tab>:{sheet,d1,match}}, counts:{…after}} and the Slack line (clean = nothing to heal)                       (works with the flag off)
   503 not-configured when the Worker has no DB binding (production in phase 1). */
export async function handleD1Mirror(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!d.isAdmin(env, b.admin_key)) return d.deny(403, 'bad-admin-key', origin);
  const action = ['status', 'sync', 'reconcile', 'dual-status', 'dual-diff'].includes(b.action) ? b.action : 'status';
  if (action === 'status') return d.okJson(await status(env), origin);
  if (action === 'dual-status') return d.okJson(await dualStatus(env), origin);   /* 31/12 gate 2: switch, queue, per-family counters, last diffs */
  if (!env.DB) return d.deny(503, 'not-configured', origin);
  const raw = await d.readSnapshot(env, 'background').catch(() => null);
  if (!raw) return d.okJson({ ok: false, error: 'no-snapshot' }, origin);
  /* gate 2 by hand: the sample diff of D1 against KV and the sheet. Runs with the switch off too (to look before turning it on); Slack only on a problem, never with quiet */
  if (action === 'dual-diff') return d.okJson(await dualNightly(env, raw, { slackPost: d.slackPost, ignoreFlag: true, quiet: b.quiet !== false }), origin);
  if (action === 'sync') return d.okJson(await mirrorSnapshot(env, copyTabs(raw), { force: !!b.full }), origin);
  return d.okJson(await reconcile(env, raw, { slackPost: d.slackPost, ignoreFlag: true, quiet: !!b.quiet }), origin);
}
