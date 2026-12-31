/* ============================================================================
   ishur.io · d1write.js · D1 gate 2: the dual-write (31/12/2026)
   ----------------------------------------------------------------------------
   docs/D1-PLAN.md phase 2. Production still READS the sheet and KV. This file
   only COPIES what the Worker writes there into D1, so that gate 3 can move
   the readers one area at a time.

   Switch: KV cfg:d1_dual = {"value":"on"} AND the D1 binding DB. Default off.
   Off costs one KV read of the flag per isolate per 5 minutes, and only when a
   copied key was written in that time. Never a D1 query.

   HOW A WRITE IS COPIED
   · The KV families are copied at ONE place, not at each of their ~60 write
     sites: kvmeter.js wraps env.RATE for the whole Worker, and its put/delete
     call the tap below AFTER the KV call was made. The tap runs only when the
     KV call succeeded. It parses nothing and awaits nothing: it puts
     {key, value, expiry, time} in a queue in memory. So a new write site, or
     a delete somebody forgot, cannot be missed, and a D1 fault cannot touch
     the KV write, the send or the call.
       wsent: wfail: wferr: wdead: wst: wamid:   → sends
       shirtry: rsvpfinal:                       → marks
       recmeta:                                  → calls (the kept call record)
       log:                                      → messages
       teamnote: teamissue:                      → team_items
   · Two writes do not live in KV and are noted by hand:
       d1Answer  an answer written to the guest row (sheetsdirect.js: every
                 call_result; snapshot.js: a batch write of column P)
       d1Call    the end-of-call record with the guest id (index.js)
   · The queue is written by d1Drain as db.batch() of at most 100 statements.
     index.js calls it at the end of every request (ctx.waitUntil), after every
     ctx.waitUntil job, every 5 s inside a cron run and at its end. A batch
     waits 3 s at most. A failed batch is tried once more at the next drain;
     three failures in a row open a breaker for 60 s (rows are then counted as
     dropped, not queued).

   IDEMPOTENT
     Every row has a natural key (the KV key, the call id, the answer's own
     timestamp) and carries the time of the KV write. An upsert replaces a
     value only when its time is the same or newer. The same write applied
     twice, or two isolates applying two writes in the wrong order, end in the
     same single row.

   NOT COPIED HERE (on purpose)
     guests.rsvp and the other guest cells: the mirror (d1mirror.js) owns the
     guests row and writes it from the sheet as read. A second writer would
     leave D1 wrong after a failed sheet write, with the row hash unchanged.

   No phone number and no message text is ever logged or posted from here.
   ========================================================================== */

export const DUAL_FLAG = 'cfg:d1_dual';
const FLAG_ON_MEMO_MS = 60e3, FLAG_OFF_MEMO_MS = 300e3, FLAG_READ_GRACE_MS = 5e3;
export const BATCH = 100;
export const QUEUE_MAX = 5000;
export const BATCH_WAIT_MS = 3000;
const BREAKER_FAILS = 3, BREAKER_MS = 60e3, STATS_EVERY_MS = 60e3;
const MAX_TEXT_BYTES = 60000;

/* ── the families ──────────────────────────────────────────────────────────
   FAMILY: KV prefix → family (what the tap copies). BUILD: a prefix, or '@call' / '@answer' for the two noted
   writes, → (op, rest, iso) => {sql, args} | null. Each family section below registers itself; taking a family out
   of the dual-write is deleting its section. */
export const FAMILY = {};
export const FAMILIES = ['sends', 'calls', 'messages', 'answers', 'team'];
const BUILD = {};
const HAND = { call: 'calls', answer: 'answers' };
function family(fam, prefixes, build) { for (const p of prefixes) { if (p[0] !== '@') FAMILY[p] = fam; BUILD[p] = build; } }
const famOf = op => (op.fam ? HAND[op.fam] : FAMILY[op.p]) || 'sends';

/* ── per-isolate state, one per D1 binding ─────────────────────────────── */
const STATE = new WeakMap();
function stateOf(db) {
  let s = STATE.get(db);
  if (!s) { s = { flag: null, flagAt: 0, readingAt: 0, buf: [], retry: [], stats: {}, statsAt: 0, fails: 0, openUntil: 0 }; STATE.set(db, s); }
  return s;
}
export function _resetD1Write(env) { if (env && env.DB) STATE.delete(env.DB); }
export function _d1WriteState(env) { return env && env.DB ? stateOf(env.DB) : null; }

const ilDay = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(ms));
const nz = v => (v == null || v === '' ? null : v);
const int = v => { if (v == null) return null; const n = Number(v); return Number.isFinite(n) && String(v).trim() !== '' ? Math.trunc(n) : null; };
const pj = v => { try { return JSON.parse(v); } catch { return null; } };
const bytes = s => new TextEncoder().encode(String(s)).length;
const fit = s => (s == null ? null : (bytes(s) <= MAX_TEXT_BYTES ? String(s) : null));
function bump(s, fam, what, n = 1) { const d = ilDay(Date.now()); const k = d + '|' + fam; const c = s.stats[k] || (s.stats[k] = { day: d, fam, written: 0, failed: 0, dropped: 0 }); c[what] += n; }

/* true / false from the memo, or null = not known right now */
function flagMemo(s, now) {
  if (s.flag === null) return null;
  return now - s.flagAt < (s.flag ? FLAG_ON_MEMO_MS : FLAG_OFF_MEMO_MS) ? s.flag : null;
}
/* The flag, read from KV at most once per memo period per isolate. A second caller that arrives while the read is in
   the air gets null and reads nothing (it does not wait on the first caller's promise: a promise of another request
   must not be awaited). */
export async function dualOn(env) {
  if (!env || !env.DB || !env.RATE) return false;
  const s = stateOf(env.DB); const now = Date.now();
  const m = flagMemo(s, now); if (m !== null) return m;
  if (s.readingAt && now - s.readingAt < FLAG_READ_GRACE_MS) return null;
  s.readingAt = now;
  let on = false;
  try { const v = JSON.parse((await env.RATE.get(DUAL_FLAG)) || 'null'); on = !!v && (v.value === 'on' || v.value === true); } catch { on = false; }
  s.flag = on; s.flagAt = Date.now(); s.readingAt = 0;
  return on;
}

/* ── the queue ─────────────────────────────────────────────────────────── */
function enqueue(s, op) {
  const now = Date.now();
  const fam = famOf(op);
  if (flagMemo(s, now) === false) return false;                                  /* known off: nothing is kept */
  if (now < s.openUntil || s.buf.length >= QUEUE_MAX) { bump(s, fam, 'dropped'); return false; }
  s.buf.push(op);
  return true;
}

/* kvmeter.js calls this for every put / delete of the wrapped namespace. Synchronous, never throws.
   done = the promise of the KV call: the copy is queued only when KV took the write. */
export function makeKvTap(db) {
  const s = stateOf(db);
  return function tap(op, k, v, o, done) {
    try {
      if (typeof k !== 'string') return;
      const i = k.indexOf(':'); if (i < 1) return;
      const p = k.slice(0, i); if (!FAMILY[p]) return;
      if (flagMemo(s, Date.now()) === false) return;                             /* the cheap way out while the switch is off */
      const val = op === 'put' ? (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : null) : null;
      if (op === 'put' && val === null) return;                                  /* a binary value is not one of ours */
      const push = () => {
        const t = Date.now(); let exp = null;
        if (op === 'put' && o) { if (Number(o.expiration) > 0) exp = Math.floor(Number(o.expiration)); else if (Number(o.expirationTtl) > 0) exp = Math.floor(t / 1000) + Math.floor(Number(o.expirationTtl)); }
        enqueue(s, { p, k, v: val, del: op !== 'put', t, exp });
      };
      if (done && typeof done.then === 'function') done.then(push, () => {}); else push();
    } catch {}
  };
}

/* ── statements ────────────────────────────────────────────────────────── */
const SQL_MARK = `INSERT INTO marks (fam, k, guest_id, day, value, at_ms, exp) VALUES (?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(fam, k) DO UPDATE SET guest_id=excluded.guest_id, day=excluded.day, value=excluded.value, at_ms=excluded.at_ms, exp=excluded.exp WHERE excluded.at_ms >= marks.at_ms`;
const SQL_STATS = `INSERT INTO dual_stats (day, fam, written, failed, dropped) VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(day, fam) DO UPDATE SET written=written+excluded.written, failed=failed+excluded.failed, dropped=dropped+excluded.dropped`;
export const tok8Of = guestId => { const m = /^G-([0-9a-f]{8})/i.exec(String(guestId || '')); return m ? m[1].toLowerCase() : ''; };

/* one queued op → {sql, args} or null (a key shape this file does not copy) */
export function statementFor(op) {
  const b = BUILD[op.fam ? '@' + op.fam : op.p];
  if (!b) return null;
  return b(op, op.fam ? '' : op.k.slice(op.p.length + 1), new Date(op.t).toISOString());
}

/* resolves true / false; never rejects, never waits longer than ms */
function bounded(make, ms) {
  return new Promise(resolve => {
    let done = false; const end = v => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    const timer = setTimeout(() => end(false), ms);
    try { Promise.resolve(make()).then(() => end(true), () => end(false)); } catch { end(false); }
  });
}

/* Write what is queued. Safe to call any time, from any request; never throws; with nothing queued it returns at
   once without a KV read or a D1 query. → {written, failed, dropped} | null (nothing to do / off). */
export async function d1Drain(env, { waitMs = BATCH_WAIT_MS, stats = false } = {}) {
  try {
    if (!env || !env.DB || !env.RATE) return null;
    const s = stateOf(env.DB);
    const statsDue = () => Object.keys(s.stats).length && (stats || Date.now() - s.statsAt > STATS_EVERY_MS);
    if (!s.buf.length && !s.retry.length && !statsDue()) return null;
    const on = await dualOn(env);
    if (on === null) return null;                                                   /* another request is reading the flag; it will drain */
    if (!on) { s.buf.length = 0; s.retry.length = 0; s.stats = {}; return null; }
    const out = { written: 0, failed: 0, dropped: 0 };
    if (s.retry.length) { s.buf.unshift(...s.retry.splice(0)); }
    while (s.buf.length) {
      const ops = s.buf.splice(0, BATCH);
      if (Date.now() < s.openUntil) { for (const op of ops) { bump(s, famOf(op), 'dropped'); out.dropped++; } continue; }
      const kept = []; const qs = [];
      for (const op of ops) {
        let q = null; try { q = statementFor(op); } catch { q = null; }
        if (q) { kept.push(op); qs.push(q); }                                       /* else: not a key shape we copy */
      }
      if (!kept.length) continue;
      const ok = await bounded(() => env.DB.batch(qs.map(q => env.DB.prepare(q.sql).bind(...q.args))), waitMs);
      if (ok) { s.fails = 0; for (const op of kept) { bump(s, famOf(op), 'written'); out.written++; } continue; }
      s.fails++;
      if (s.fails >= BREAKER_FAILS) s.openUntil = Date.now() + BREAKER_MS;
      for (const op of kept) { if (op.r || Date.now() < s.openUntil) { bump(s, famOf(op), 'failed'); out.failed++; } else { op.r = 1; s.retry.push(op); } }
      break;                                                                        /* D1 is not answering: stop here, the rest waits for the next drain */
    }
    if (statsDue() && Date.now() >= s.openUntil) {
      const rows = Object.values(s.stats); s.stats = {}; s.statsAt = Date.now();
      let ok = false;
      try { ok = await bounded(() => env.DB.batch(rows.map(c => env.DB.prepare(SQL_STATS).bind(c.day, c.fam, c.written, c.failed, c.dropped))), waitMs); } catch { ok = false; }
      if (!ok) for (const c of rows) { const k = c.day + '|' + c.fam; const cur = s.stats[k]; if (cur) { cur.written += c.written; cur.failed += c.failed; cur.dropped += c.dropped; } else s.stats[k] = c; }
    }
    return out;
  } catch { return null; }
}

/* Called once per invocation, after meterEnv. Without the DB binding it does nothing at all. With it, the isolate's KV
   wrapper gets the tap (set once). The tap itself is free while the switch is off. */
export function installD1Dual(env, setKvTap) {
  try { if (!env || !env.DB || !env.RATE) return false; return setKvTap(env, () => makeKvTap(env.DB)); } catch { return false; }
}

/* ── index.js wiring ───────────────────────────────────────────────────── */
/* ctx whose waitUntil also drains the queue when the job ends (a job may write KV after the handler returned).
   Without DB the very same ctx comes back. */
export function d1Ctx(env, ctx) {
  if (!env || !env.DB || !ctx || typeof ctx.waitUntil !== 'function') return ctx;
  return {
    waitUntil(p) { ctx.waitUntil(p); try { const d = () => d1Drain(env); ctx.waitUntil(Promise.resolve(p).then(d, d)); } catch {} },
    passThroughOnException() { try { if (typeof ctx.passThroughOnException === 'function') ctx.passThroughOnException(); } catch {} },
    get props() { return ctx.props; },
  };
}

/* ── status ────────────────────────────────────────────────────────────── */
export async function dualStatus(env) {
  if (!env || !env.DB) return { ok: true, bound: false };
  const s = stateOf(env.DB);
  const flag = await dualOn(env);
  let stats = null, diffs = null, migrated = false;
  try { stats = ((await env.DB.prepare('SELECT day, fam, written, failed, dropped FROM dual_stats ORDER BY day DESC, fam LIMIT 40').all()) || {}).results || []; migrated = true; } catch { stats = null; }
  try { diffs = ((await env.DB.prepare("SELECT at, note FROM mirror_runs WHERE kind = 'dualdiff' ORDER BY id DESC LIMIT 14").all()) || {}).results || []; } catch { diffs = null; }
  return { ok: true, bound: true, flag: !!flag, migrated, queue: s.buf.length, breaker_open: Date.now() < s.openUntil, stats, diffs };
}

/* ══ (a) sends ═════════════════════════════════════════════════════════════
   wsent: wfail: wferr: wdead: wst: <token>:<wave>:<phone> → one row of `sends`, one column set per marker.
   wamid:<id> {token, wave, phone} → wa_id of that row. `status`, `code`, `tries` are derived from the markers. */
const SEND_COL = { wsent: 'sent', wfail: 'fail', wferr: 'err', wdead: 'dead', wst: 'dlv' };
const SEND_SQL = {};
function sendSql(col) {
  if (SEND_SQL[col]) return SEND_SQL[col];
  const x = c => (c === col ? 'excluded.' : 'sends.') + c;
  SEND_SQL[col] = `INSERT INTO sends (token, wave, phone, status, code, tries, at, day, ${col}, ${col}_ms, ${col}_exp) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(token, wave, phone) DO UPDATE SET ${col}=excluded.${col}, ${col}_ms=excluded.${col}_ms, ${col}_exp=excluded.${col}_exp,
      status = CASE WHEN ${x('dead')} IS NOT NULL THEN 'dead' WHEN ${x('sent')} IS NOT NULL THEN 'sent' WHEN ${x('fail')} IS NOT NULL THEN 'failed' WHEN ${x('err')} IS NOT NULL THEN 'error' ELSE 'none' END,
      code = COALESCE(${x('dead')}, ${x('err')}),
      tries = COALESCE(CAST(${x('fail')} AS INTEGER), 0)` +
      (col === 'sent' ? `, at = CASE WHEN excluded.sent IS NOT NULL THEN excluded.at ELSE sends.at END, day = CASE WHEN excluded.sent IS NOT NULL THEN excluded.day ELSE sends.day END` : '') + `
    WHERE sends.${col}_ms IS NULL OR excluded.${col}_ms >= sends.${col}_ms`;
  return SEND_SQL[col];
}
const SQL_WA = `INSERT INTO sends (token, wave, phone, status, tries, at, day, wa_id, wa_ms) VALUES (?, ?, ?, 'none', 0, ?, ?, ?, ?)
  ON CONFLICT(token, wave, phone) DO UPDATE SET wa_id=excluded.wa_id, wa_ms=excluded.wa_ms WHERE sends.wa_ms IS NULL OR excluded.wa_ms >= sends.wa_ms`;
family('sends', Object.keys(SEND_COL), (op, rest, iso) => {
  const part = rest.split(':'); if (part.length !== 3 || !part[0] || !part[1] || !part[2]) return null;
  const col = SEND_COL[op.p]; const v = op.del ? null : String(op.v);
  const status = v === null ? 'none' : col === 'dead' ? 'dead' : col === 'sent' ? 'sent' : col === 'fail' ? 'failed' : col === 'err' ? 'error' : 'none';
  return { sql: sendSql(col), args: [part[0], part[1], part[2], status, v !== null && (col === 'dead' || col === 'err') ? v : null, v !== null && col === 'fail' ? (int(v) || 0) : 0, iso, ilDay(op.t), v, op.t, op.del ? null : op.exp] };
});
family('sends', ['wamid'], (op, rest, iso) => {
  if (op.del) return null;
  const m = pj(op.v); if (!m || !m.token || !m.phone) return null;                   /* a lead's wamid record has no event token */
  return { sql: SQL_WA, args: [String(m.token), String(m.wave || 1), String(m.phone), iso, ilDay(op.t), rest, op.t] };
});
/* ══ end (a) ══ */

/* ══ (b) calls ═════════════════════════════════════════════════════════════
   shirtry:<guest>:<day> ('1' = rung today, 'skip'; deleted when the try is given back) → `marks`. It is a state of
   the day, NOT a call: it never makes a `calls` row.
   recmeta:<call_id> (audit.keepCall: the kept record of every call) and d1Call (the end-of-call webhook: the guest,
   the answer, why it ended) → one row of `calls`. Two writers, one row: each keeps what the other wrote. */
const CALL_COLS = ['token', 'guest_id', 'phone', 'agent', 'kind', 'started_at', 'day', 'duration_ms', 'outcome', 'rsvp', 'party', 'disconnection_reason', 'recording_key', 'summary'];
const SQL_CALL = `INSERT INTO calls (call_id, ${CALL_COLS.join(', ')}) VALUES (?, ${CALL_COLS.map(() => '?').join(', ')})
  ON CONFLICT(call_id) DO UPDATE SET ${CALL_COLS.map(c => `${c}=COALESCE(excluded.${c}, calls.${c})`).join(', ')}`;
family('calls', ['shirtry'], (op, rest) => {
  const m = /^(.+):(\d{4}-\d{2}-\d{2})$/.exec(rest); if (!m) return null;
  return { sql: SQL_MARK, args: ['shirtry', rest, m[1], m[2], op.del ? null : String(op.v), op.t, op.del ? null : op.exp] };
});
family('calls', ['recmeta'], (op, rest, iso) => {
  if (op.del || !rest) return null;
  const r = pj(op.v); if (!r) return null;
  const started = nz(r.at) || iso;
  return { sql: SQL_CALL, args: [rest, nz(r.token), null, nz(r.phone), nz(r.agent), null, started, ilDay(Date.parse(started) || op.t), int(r.duration_ms), nz(r.outcome), null, null, null, Number(r.bytes) > 0 ? 'rec/' + rest : null, null] };
});
family('calls', ['@call'], (op, _rest, iso) => {
  const c = op.c; const started = nz(c.started_at) || iso;
  return { sql: SQL_CALL, args: [String(c.call_id), nz(c.token), nz(c.guest_id), nz(c.phone), nz(c.agent), nz(c.kind), started, ilDay(Date.parse(started) || op.t), int(c.duration_ms), nz(c.outcome), nz(c.rsvp), int(c.party), nz(c.disconnection_reason), nz(c.recording_key), nz(c.summary) == null ? null : String(c.summary).slice(0, 1000)] };
});
/* index.js, end of a call. c: {call_id, token, guest_id, kind, started_at, duration_ms, rsvp, party, disconnection_reason, summary} */
export function d1Call(env, c) {
  try {
    if (!env || !env.DB || !c || !c.call_id) return false;
    return enqueue(stateOf(env.DB), { fam: 'call', t: Date.now(), c });
  } catch { return false; }
}
/* ══ end (b) ══ */

/* ══ (c) messages ══════════════════════════════════════════════════════════
   log:<phone>:<ts> (calendar-log.js putLog, the one log writer) → one row of `messages`, id = "<phone>:<ts>".
   The delivery-status rewrite puts the same key again → the same row. A delete marks the row (deleted_at). */
const MSG_COLS = ['phone', 'token', 'line', 'direction', 'kind', 'body', 'status', 'at', 'day', 'wa_id', 'who', 'tmpl', 'extra', 'at_ms', 'deleted_at'];
const SQL_MSG = `INSERT INTO messages (id, ${MSG_COLS.join(', ')}) VALUES (?, ${MSG_COLS.map(() => '?').join(', ')})
  ON CONFLICT(id) DO UPDATE SET ${MSG_COLS.map(c => `${c}=excluded.${c}`).join(', ')} WHERE messages.at_ms IS NULL OR excluded.at_ms >= messages.at_ms`;
const SQL_MSG_DEL = `INSERT INTO messages (id, phone, direction, at, day, at_ms, deleted_at) VALUES (?, ?, '', ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET deleted_at=excluded.deleted_at, at_ms=excluded.at_ms WHERE messages.at_ms IS NULL OR excluded.at_ms >= messages.at_ms`;
const MSG_KNOWN = new Set(['dir', 'type', 'ch', 'text', 'status', 'at', 'id', 'who', 'tmpl', 'tok']);
family('messages', ['log'], (op, rest, iso) => {
  const m = /^(\d{5,20}):(\d{10,14})$/.exec(rest); if (!m) return null;
  const ts = Number(m[2]);
  if (op.del) return { sql: SQL_MSG_DEL, args: [rest, m[1], new Date(ts).toISOString(), ilDay(ts), op.t, iso] };
  const r = pj(op.v); if (!r || typeof r !== 'object') return null;
  const extra = {}; for (const [k, v] of Object.entries(r)) if (!MSG_KNOWN.has(k) && v !== undefined && v !== null && v !== '') extra[k] = v;
  const at = nz(r.at) || new Date(ts).toISOString();
  return { sql: SQL_MSG, args: [rest, m[1], nz(r.tok), nz(r.ch), String(r.dir || ''), nz(r.type), fit(r.text == null ? null : String(r.text)), nz(r.status), at, ilDay(ts), nz(r.id), nz(r.who), nz(r.tmpl),
    Object.keys(extra).length ? fit(JSON.stringify(extra)) : null, op.t, null] };
});
/* ══ end (c) ══ */

/* ══ (d) answers ═══════════════════════════════════════════════════════════
   The answer itself lives in the guest row of the sheet, so it is noted where the Worker writes it:
     · sheetsdirect.js sheetHookFetch, the one door of every call_result (a call, a WhatsApp reply, the link, the team)
     · snapshot.js noteSheetWrite, a batch that wrote column P or N (the corrections and reopen routes)
   → one row of `answers_history` per write; `dedupe` makes a replay a no-op.
   rsvpfinal:<guest> (the final-answer marker; deleted on a correction) → `marks`. */
const SQL_ANSWER = `INSERT OR IGNORE INTO answers_history (token, guest_id, rsvp, party, method, source_id, who, at, day, dedupe, answer, call_status, confirmed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
family('answers', ['rsvpfinal'], (op, rest) => {
  if (!rest) return null;
  return { sql: SQL_MARK, args: ['rsvpfinal', rest, rest, null, op.del ? null : String(op.v), op.t, op.del ? null : op.exp] };
});
family('answers', ['@answer'], op => {
  const a = op.a;   /* token = the first 8 characters of the event token, as in the guest id */
  return { sql: SQL_ANSWER, args: [tok8Of(a.guest_id) || String(a.token || '').slice(0, 8), String(a.guest_id), a.rsvp == null ? null : String(a.rsvp), int(a.party), nz(a.method), nz(a.source_id), nz(a.who), a.at, ilDay(Date.parse(a.at) || op.t), a.dedupe, nz(a.answer), a.call_status == null ? null : String(a.call_status), a.confirmed ? 1 : 0] };
});
/* An answer written to the guest row. a: {guest_id, rsvp, party, answer, call_status, ts, method, source_id, who, token, confirmed}.
   '__keep__' means "this cell was not written". Nothing is noted when neither the answer nor the party count was written. */
export function d1Answer(env, a) {
  try {
    if (!env || !env.DB || !a || !a.guest_id) return false;
    const keep = v => v === '__keep__' || v === undefined;
    if (keep(a.rsvp) && keep(a.party)) return false;
    const s = stateOf(env.DB); const t = Date.now();
    /* every sender stamps ts as an ISO instant; anything else (a dd/mm text would be read as mm/dd) is not trusted */
    const at = /^\d{4}-\d{2}-\d{2}T/.test(String(a.ts || '')) && Number.isFinite(Date.parse(a.ts)) ? new Date(Date.parse(a.ts)).toISOString() : new Date(t).toISOString();
    const rsvp = keep(a.rsvp) ? null : String(a.rsvp == null ? '' : a.rsvp), party = keep(a.party) ? null : a.party;
    const label = String(a.answer || '');
    const method = a.method || (/וואטסאפ/.test(label) ? 'wa' : /SMS|קישור/i.test(label) ? 'link' : null);
    return enqueue(s, { fam: 'answer', t, a: { ...a, rsvp, party, at, method,
      /* the caller's own timestamp is part of the key: the same write replayed (an outbox retry, a second isolate) is one row */
      dedupe: a.dedupe || `${a.guest_id}|${at}|${rsvp == null ? '~' : rsvp}|${party == null ? '~' : party}` } });
  } catch { return false; }
}
/* sheetsdirect.js sheetHookFetch: the one door of every call_result. bodyText is what was sent, res the writer's answer.
   Nothing is noted unless the writer answered 200. 'confirmed' = it answered JSON (a row was written); a bare text
   "Accepted" is what the door answers when the guest row was not found. */
export function d1AnswerFromHook(env, bodyText, res) {
  try {
    if (!env || !env.DB || !res || res.status !== 200 || typeof bodyText !== 'string' || bodyText.indexOf('call_result') < 0) return false;
    if (flagMemo(stateOf(env.DB), Date.now()) === false) return false;
    const b = pj(bodyText); if (!b || b.event_type !== 'call_result' || !b.guest_id) return false;
    let json = false; try { json = /json/i.test(String(res.headers.get('Content-Type') || '')); } catch {}
    return d1Answer(env, { guest_id: String(b.guest_id).trim(), rsvp: b.rsvp, party: b.party, answer: b.answer, call_status: b.call_status === '__keep__' ? null : b.call_status, ts: b.ts, confirmed: json });
  } catch { return false; }
}
/* a batchUpdate that wrote column P (answer) or N (party) of guest rows: [{guest_id, rsvp, party}] as snapshot.js resolved them.
   confirmed is 0: snapshot.js notes the write when it was sent OR queued in the outbox for a replay, and cannot tell which. */
export function d1SheetAnswers(env, list, now = Date.now()) {
  const by = new Map();                                                             /* one batch may carry P and N of a row as two ranges */
  for (const x of list || []) { if (!x || !x.guest_id) continue; const c = by.get(x.guest_id) || {}; by.set(x.guest_id, { guest_id: x.guest_id, rsvp: x.rsvp !== undefined ? x.rsvp : c.rsvp, party: x.party !== undefined ? x.party : c.party }); }
  let n = 0;
  for (const x of by.values()) if (d1Answer(env, { ...x, method: 'manual', answer: 'עדכון ידני', confirmed: false, ts: new Date(now).toISOString(),
    dedupe: `sb|${x.guest_id}|${x.rsvp === undefined ? '~' : x.rsvp}|${x.party === undefined ? '~' : x.party}|${Math.floor(now / 60000)}` })) n++;
  return n;
}
/* ══ end (d) ══ */

/* ══ (e) team items ════════════════════════════════════════════════════════
   teamnote:<ts>:<id> (teamnotes.js) and teamissue:<id> (teamissues.js) → one row of `team_items`, id = the KV key,
   with the whole document in `raw`. */
const TEAM_COLS = ['kind', 'type', 'title', 'text', 'status', 'event_token', 'opener', 'assignee', 'at', 'done_at', 'raw', 'at_ms', 'exp', 'deleted_at'];
const SQL_TEAM = `INSERT INTO team_items (id, ${TEAM_COLS.join(', ')}) VALUES (?, ${TEAM_COLS.map(() => '?').join(', ')})
  ON CONFLICT(id) DO UPDATE SET ${TEAM_COLS.map(c => `${c}=excluded.${c}`).join(', ')} WHERE team_items.at_ms IS NULL OR excluded.at_ms >= team_items.at_ms`;
const SQL_TEAM_DEL = `INSERT INTO team_items (id, kind, at, at_ms, deleted_at) VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET deleted_at=excluded.deleted_at, at_ms=excluded.at_ms WHERE team_items.at_ms IS NULL OR excluded.at_ms >= team_items.at_ms`;
family('team', ['teamnote', 'teamissue'], (op, _rest, iso) => {
  const kind = op.p === 'teamnote' ? 'note' : 'issue';
  if (op.del) return { sql: SQL_TEAM_DEL, args: [op.k, kind, iso, op.t, iso] };
  const r = pj(op.v); if (!r || typeof r !== 'object') return null;
  const ev = r.event && typeof r.event === 'object' ? r.event : null;
  return { sql: SQL_TEAM, args: [op.k, kind, nz(r.type), nz(r.title), fit(r.text == null ? null : String(r.text)), nz(r.status), nz(ev ? ev.t8 : r.invoice_token), nz(r.opener), nz(r.assignee),
    nz(r.at) || nz(r.created_at) || iso, nz(r.done_at) || (r.status === 'done' || r.status === 'closed' ? nz(r.updated_at) : null), fit(op.v), op.t, op.exp, null] };
});
/* ══ end (e) ══ */

/* ══ the nightly sample diff ═══════════════════════════════════════════════ */
/* The size of the sample is set by the Worker's limit of 1,000 subrequests per invocation, which the nightly cron
   shares with its other jobs: 3 events × 10 guests × (2 waves × 3 markers + 2 marks) = 240 KV reads, plus at most
   40 for the rows checked from the D1 side. MAX_KV_READS stops the diff whatever the arguments. The window of guests
   moves every night, so an event of 300 guests is covered in a month. */
export const SAMPLE_EVENTS = 3, SAMPLE_GUESTS = 10, SETTLE_MS = 10 * 60e3, MAX_KV_READS = 300, MAX_KV_ERRORS = 5;
const DIFF_WAVES = ['1', '2'];
const MISS = Symbol('kv-read-failed');
const digits = v => String(v || '').replace(/\D/g, '');
const normPhone = v => { const d = digits(v); return d.startsWith('972') ? d : d.startsWith('0') ? '972' + d.slice(1) : d; };
function eventDay(v) {
  const s = String(v || '').trim(); let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[./](\d{1,2})[./](\d{2,4})/.exec(s); if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return '';
}
/* the events nearest to today (the ones being sent and called now), at most n */
export function sampleEvents(raw, today, n = SAMPLE_EVENTS) {
  const out = [];
  for (const r of (raw && raw.events && raw.events.values) || []) {
    const token = String((r || [])[1] || '').trim(); const d = eventDay((r || [])[6]);
    if (!token || !d || String(r[27] || '').trim()) continue;
    out.push({ token, day: d, dist: Math.abs(Date.parse(d) - Date.parse(today)) / 86400e3 });
  }
  return out.sort((a, b) => a.dist - b.dist || (a.token < b.token ? -1 : 1)).slice(0, n);
}
const live = (v, exp, nowS) => (v != null && (exp == null || exp > nowS) ? String(v) : null);

/* Compares D1 with its sources for a sample: a few events, a window of their guests, a few of today's rows.
   KV is read by known keys only (never list()). The output holds counts and guest ids, never a phone or a text.
   kv_only = KV has a value D1 does not: written before the switch (no backfill yet) or a lost copy.
   diff    = D1 holds something KV / the sheet does not say. */
export async function dualDiff(env, raw, { now = Date.now(), events = SAMPLE_EVENTS, guests = SAMPLE_GUESTS, maxKv = MAX_KV_READS } = {}) {
  maxKv = Math.min(Number(maxKv) || MAX_KV_READS, MAX_KV_READS);
  const fams = {}; const F = f => fams[f] || (fams[f] = { checked: 0, match: 0, diff: 0, kv_only: 0 });
  const examples = []; const ex = (fam, what, id) => { if (examples.length < 12) examples.push({ fam, what, id: String(id).slice(0, 60) }); };
  /* a read that failed, or that the cap refused, is MISS: the value is not judged (never counted as a difference) */
  let kvReads = 0, kvErrors = 0, capped = false;
  const kget = async k => { if (kvReads >= maxKv) { capped = true; return MISS; } kvReads++; try { return await env.RATE.get(k); } catch { kvErrors++; return MISS; } };
  const nowS = Math.floor(now / 1000), today = ilDay(now), settled = now - SETTLE_MS;
  const cmp = (fam, kv, d1, d1Ms, id, what) => {
    if (kv === MISS) return;
    const f = F(fam);
    if (d1Ms != null && d1Ms > settled) return;                                     /* too fresh: the other side may not have it yet */
    f.checked++;
    if ((kv == null ? null : String(kv)) === (d1 == null ? null : String(d1))) f.match++;
    else if (d1 == null) f.kv_only++;
    else { f.diff++; ex(fam, what, id); }
  };
  const picked = sampleEvents(raw, today, events);
  const gAll = (raw && raw.guests && raw.guests.values) || [];
  const all = async (sql, ...a) => ((await env.DB.prepare(sql).bind(...a).all()) || {}).results || [];
  for (const ev of picked) {
    const rows = gAll.filter(g => String((g || [])[28] || '').trim() === ev.token && String(g[2] || '').trim());
    const start = rows.length > guests ? (Math.floor(now / 86400e3) * guests) % rows.length : 0;       /* another window each night */
    const win = rows.length > guests ? [...rows.slice(start), ...rows.slice(0, start)].slice(0, guests) : rows;
    /* the guest row: sheet vs D1 (the mirror's work), field by field */
    const d1g = new Map((await all('SELECT key, rsvp, party, sent, call_status FROM guests WHERE token = ? AND deleted_at IS NULL', ev.token)).map(r => [r.key, r]));
    for (const g of win) {
      const id = String(g[2]).trim(); const d = d1g.get(id); const f = F('guests');
      for (const [name, i, isInt] of [['rsvp', 15], ['party', 13, 1], ['sent', 8], ['call_status', 21]]) {
        f.checked++;
        const sv = String(g[i] == null ? '' : g[i]); const want = isInt ? (/^-?\d+$/.test(sv.trim()) ? String(Number(sv.trim())) : '') : sv;
        const have = d ? String(d[name] == null ? '' : d[name]) : null;
        if (have === want) f.match++; else { f.diff++; ex('guests', name, id); }
      }
    }
    /* sends: the five markers of waves 1 to 3 */
    const d1s = new Map((await all('SELECT * FROM sends WHERE token = ?', ev.token)).map(r => [r.wave + '|' + r.phone, r]));
    const d1m = new Map((await all("SELECT fam, k, value, at_ms, exp FROM marks WHERE (fam = 'rsvpfinal' OR (fam = 'shirtry' AND day = ?)) AND guest_id IN (SELECT key FROM guests WHERE token = ?)", today, ev.token)).map(r => [r.fam + ':' + r.k, r]));
    const d1a = new Map((await all('SELECT guest_id, rsvp, MAX(at) AS at FROM answers_history WHERE token = ? AND rsvp IS NOT NULL GROUP BY guest_id', ev.token.slice(0, 8))).map(r => [r.guest_id, r]));
    for (const g of win) {
      if (kvReads + DIFF_WAVES.length * 3 + 2 > maxKv) { capped = true; break; }
      const id = String(g[2]).trim(), phone = normPhone(g[4]);
      if (phone) for (const w of DIFF_WAVES) {
        const d = d1s.get(w + '|' + phone) || {};
        const [ks, kd, kt] = await Promise.all([kget(`wsent:${ev.token}:${w}:${phone}`), kget(`wdead:${ev.token}:${w}:${phone}`), kget(`wst:${ev.token}:${w}:${phone}`)]);
        cmp('sends', ks, live(d.sent, d.sent_exp, nowS), d.sent_ms, id, 'wsent:' + w);
        cmp('sends', kd, live(d.dead, d.dead_exp, nowS), d.dead_ms, id, 'wdead:' + w);
        cmp('sends', kt, live(d.dlv, d.dlv_exp, nowS), d.dlv_ms, id, 'wst:' + w);
      }
      const [kt, kf] = await Promise.all([kget(`shirtry:${id}:${today}`), kget('rsvpfinal:' + id)]);
      const mt = d1m.get(`shirtry:${id}:${today}`) || {}, mf = d1m.get('rsvpfinal:' + id) || {};
      cmp('calls', kt, live(mt.value, mt.exp, nowS), mt.at_ms, id, 'shirtry');
      cmp('answers', kf, live(mf.value, mf.exp, nowS), mf.at_ms, id, 'rsvpfinal');
      /* the newest answer D1 saw written for this guest must be the answer on the row (a hand edit in the sheet shows here too) */
      const a = d1a.get(id);
      if (a && Date.parse(a.at) < settled) { const f = F('answers'); f.checked++; if (String(a.rsvp) === String(g[15] == null ? '' : g[15]).trim()) f.match++; else { f.diff++; ex('answers', 'history-vs-sheet', id); } }
    }
  }
  /* rows that have no key derivable from the sheet: D1 → KV, a few of the newest settled rows */
  for (const r of await all('SELECT id, body, status, deleted_at, at_ms FROM messages WHERE day = ? AND at_ms < ? ORDER BY at_ms DESC LIMIT 20', today, settled)) {
    const v = await kget('log:' + r.id); if (v === MISS) continue;
    const f = F('messages'); f.checked++;
    const k = pj(v);
    const same = r.deleted_at ? !k : !!k && String(k.text == null ? '' : k.text) === String(r.body == null ? '' : r.body) && String(k.status || '') === String(r.status || '');
    if (same) f.match++; else { f.diff++; ex('messages', k ? 'field' : 'missing-in-kv', rowHashId(r.id)); }
  }
  for (const r of await all('SELECT id, status, deleted_at, exp FROM team_items WHERE at_ms < ? ORDER BY at_ms DESC LIMIT 10', settled)) {
    if (r.exp != null && r.exp <= nowS) continue;
    const v = await kget(r.id); if (v === MISS) continue;
    const f = F('team'); f.checked++;
    const k = pj(v);
    if (r.deleted_at ? !k : !!k && String(k.status || '') === String(r.status || '')) f.match++; else { f.diff++; ex('team', k ? 'status' : 'missing-in-kv', r.id); }
  }
  for (const r of await all("SELECT call_id, duration_ms FROM calls WHERE day = ? AND recording_key IS NOT NULL ORDER BY started_at DESC LIMIT 10", today)) {
    const v = await kget('recmeta:' + r.call_id); if (v === MISS) continue;
    const f = F('calls'); f.checked++;
    const k = pj(v);
    if (k && Number(k.duration_ms || 0) === Number(r.duration_ms || 0)) f.match++; else { f.diff++; ex('calls', k ? 'duration' : 'missing-in-kv', r.call_id); }
  }
  const total = Object.values(fams).reduce((n, f) => n + f.diff, 0);
  /* a night on which KV did not answer is a check that did not run, not a list of differences */
  return { ok: kvErrors <= MAX_KV_ERRORS, ...(kvErrors > MAX_KV_ERRORS ? { error: 'kv-read-failed' } : {}), events: picked.map(e => e.token.slice(0, 8)), kv_reads: kvReads, kv_errors: kvErrors, capped, fams, diff: total, kv_only: Object.values(fams).reduce((n, f) => n + f.kv_only, 0), examples };
}
/* a message id is <phone>:<ts>: the diff names it without the phone */
function rowHashId(id) { const s = String(id); let h = 0; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; return 'm' + (h >>> 0).toString(16) + ':' + s.split(':').pop(); }

export function dualDiffText(rep, counters) {
  const he = { guests: 'אורחים (גיליון)', sends: 'שליחות', calls: 'שיחות', answers: 'תשובות', messages: 'הודעות', team: 'משימות צוות' };
  const lines = Object.entries(rep.fams || {}).filter(([, f]) => f.diff).map(([k, f]) => `⚠️ ${he[k] || k}: ${f.diff} הבדלים מתוך ${f.checked} שנבדקו`);
  const bad = (counters || []).filter(c => c.failed || c.dropped).map(c => `⚠️ ${he[c.fam] || c.fam}: ${c.failed} כתיבות נכשלו, ${c.dropped} לא נוסו`);
  return `🗄️ *D1 · כתיבה כפולה · בדיקת לילה*\n${[...lines, ...bad].join('\n')}` + (rep.error ? `\nהבדיקה נכשלה` : '');
}

/* The nightly step (and the hand route). Runs only with the switch on. Never throws. Slack only when something is wrong:
   a difference, a failed or dropped write today, or a check that could not run. */
export async function dualNightly(env, raw, deps = {}) {
  try {
    if (!env || !env.DB || !env.RATE) return { ok: false, skipped: 'no-db' };
    if (!deps.ignoreFlag && !(await dualOn(env))) return { ok: false, skipped: 'off' };
    await d1Drain(env, { stats: true });
    let rep;
    try { rep = await dualDiff(env, raw, deps); } catch (e) { rep = { ok: false, error: String((e && e.message) || e).slice(0, 200), fams: {}, diff: 0, kv_only: 0, examples: [] }; }
    const today = ilDay(deps.now || Date.now());
    let counters = []; try { counters = ((await env.DB.prepare('SELECT fam, written, failed, dropped FROM dual_stats WHERE day = ?').bind(today).all()) || {}).results || []; } catch {}
    rep.counters = counters;
    rep.problem = !rep.ok ? 'failed' : rep.diff ? 'diff' : counters.some(c => c.failed || c.dropped) ? 'lost-writes' : '';
    try { await env.DB.prepare('INSERT INTO mirror_runs (at, kind, upserted, deleted, ms, note) VALUES (?, ?, 0, 0, 0, ?)').bind(new Date().toISOString(), 'dualdiff', JSON.stringify({ ok: rep.ok, problem: rep.problem, diff: rep.diff, kv_only: rep.kv_only, kv_reads: rep.kv_reads, events: rep.events, fams: rep.fams, counters, examples: rep.examples, error: rep.error })).run(); } catch {}
    rep.posted = false;
    if (rep.problem && deps.slackPost && !deps.quiet) { try { await deps.slackPost(env, dualDiffText(rep, counters), { oneoff: true }); rep.posted = true; } catch {} }
    return rep;
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 200) }; }
}
