/* 29/11 (Richard: "זה אמור לרוץ בלעדיך, זה מתוזמן במערכת"): one-off guest sends that run inside the Worker,
   not from a Claude session that may be asleep.

   KV oneoff:<id> = {
     id, kind: 'btnmap' | 'resend' | 'confirmed', token, at (ISO, not before), note,
     items: [guest_id | phone] (empty for btnmap = every guest of the event, for confirmed = every מגיע guest, filled on the first run),
     only_open: true → skip a guest who answered מגיע / לא מגיע since,
     status: 'pending' | 'running' | 'done' | 'cancelled',
     results: { <item>: { ok, error?, skip?, tries } }, created_at, done_at
   }
   The every-10-minutes cron calls drainOneoffs(): a due job runs only inside guest hours (09:00–19:00 Israel) and never
   Fri 14:00 → Sun 06:00. At most PER_TICK items per tick; a failed item is tried again on a later tick, up to
   MAX_TRIES. When nothing is left, one Slack line with the totals.

   deps: { now(), shabbatHold(ms), sendItem(env, job, item) → {ok, error?, skip?},
           expandItems(env, job) → [item], isOpen(env, job, item) → bool, slackPost(env, text, {oneoff: true}), logEvent(env, row) } */

export const PER_TICK = 25;
export const MAX_TRIES = 3;
const KINDS = new Set(['btnmap', 'resend', 'confirmed', 'table']);   /* table (15/12): the short table-number follow-up, only to a מגיע guest who has a table at send time */
export const PER_TICK_MAX = 60;   /* confirmed (30/11): an event reminder without buttons to every guest who is מגיע at send time */

export function ilHour(ms) {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hourCycle: 'h23' }).format(new Date(ms)));
}
export function hoursOpen(ms, shabbatHold) {
  const h = ilHour(ms);
  return h >= 9 && h < 19 && !shabbatHold(ms);
}

export function validateJob(b, nowMs = Date.now()) {
  const kind = String(b.kind || '');
  if (!KINDS.has(kind)) return { error: 'bad-kind' };
  const token = String(b.token || '').trim();
  if (!/^[0-9a-f-]{36}$/.test(token)) return { error: 'bad-token' };
  const at = new Date(b.at || nowMs);
  if (isNaN(at)) return { error: 'bad-at' };
  const items = Array.isArray(b.items) ? [...new Set(b.items.map(x => String(x || '').trim()).filter(Boolean))] : [];
  if (kind === 'resend' && !items.length) return { error: 'no-items' };
  if (items.length > 2000) return { error: 'too-many' };
  return { job: { kind, token, at: at.toISOString(), items, only_open: b.only_open !== false, note: String(b.note || '').slice(0, 200), per_tick: Math.min(PER_TICK_MAX, Math.max(1, Math.round(Number(b.per_tick) || PER_TICK))) } };
}

export async function createJob(env, b, nowMs = Date.now()) {
  const v = validateJob(b, nowMs);
  if (v.error) return { ok: false, error: v.error };
  const id = new Date(nowMs).toISOString().slice(0, 10) + '-' + Math.random().toString(36).slice(2, 8);
  const job = { id, ...v.job, status: 'pending', results: {}, created_at: new Date(nowMs).toISOString() };
  await env.RATE.put('oneoff:' + id, JSON.stringify(job), { expirationTtl: 60 * 86400 });
  return { ok: true, job };
}

export async function listJobs(env) {
  const out = [];
  let cursor;
  do {
    const l = await env.RATE.list({ prefix: 'oneoff:', cursor });
    for (const k of l.keys || []) {
      try { const j = JSON.parse((await env.RATE.get(k.name)) || 'null'); if (j) out.push(j); } catch {}
    }
    cursor = l.list_complete ? null : l.cursor;
  } while (cursor);
  return out.sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

export function tally(job) {
  const t = { sent: 0, skipped: 0, failed: 0, left: 0, errors: {} };
  for (const it of job.items || []) {
    const r = (job.results || {})[it];
    if (!r) { t.left++; continue; }
    if (r.ok) t.sent++;
    else if (r.skip) t.skipped++;
    else if ((r.tries || 0) >= MAX_TRIES) { t.failed++; t.errors[r.error || '?'] = (t.errors[r.error || '?'] || 0) + 1; }
    else t.left++;
  }
  return t;
}

/* one job, one tick: returns the job (mutated) */
export async function runJob(env, job, deps) {
  const now = deps.now();
  if (job.status === 'done' || job.status === 'cancelled') return job;
  if (Date.parse(job.at) > now) return job;
  if (!hoursOpen(now, deps.shabbatHold)) return job;
  if (!job.items.length && deps.expandItems) job.items = await deps.expandItems(env, job);
  job.status = 'running';
  let used = 0;
  for (const it of job.items) {
    if (used >= (job.per_tick || PER_TICK)) break;
    const r = job.results[it] || { tries: 0 };
    if (r.ok || r.skip || r.tries >= MAX_TRIES) continue;
    if (!hoursOpen(deps.now(), deps.shabbatHold)) break;
    used++;
    if (job.only_open && deps.isOpen && !(await deps.isOpen(env, job, it).catch(() => true))) {
      job.results[it] = { ok: false, skip: true, error: 'answered', tries: r.tries };
      continue;
    }
    let res;
    try { res = await deps.sendItem(env, job, it); } catch (e) { res = { ok: false, error: String((e && e.message) || e).slice(0, 80) }; }
    job.results[it] = res && res.ok ? { ok: true, tries: r.tries + 1 }
      : { ok: false, skip: !!(res && res.skip), error: String((res && res.error) || 'failed').slice(0, 80), tries: r.tries + 1 };
    if (res && res.stop) break;
  }
  const t = tally(job);
  if (!t.left) {
    job.status = 'done'; job.done_at = new Date(deps.now()).toISOString();
    const errs = Object.entries(t.errors).map(([e, n]) => `${e} ×${n}`).join(', ');
    const line = `שליחה מתוזמנת הסתיימה · ${job.note || job.kind} · אירוע ${job.token.slice(0, 8)}\n• נשלחו ${t.sent} · דולגו ${t.skipped} · נכשלו ${t.failed}${errs ? ' (' + errs + ')' : ''}`;
    if (deps.slackPost) await deps.slackPost(env, line, { oneoff: true }).catch(() => {});
    if (deps.logEvent) await deps.logEvent(env, { area: 'שליחה', action: 'שליחה מתוזמנת הסתיימה', ok: !t.failed, review: !!t.failed, token: job.token, detail: line }).catch(() => {});
  }
  return job;
}

export async function drainOneoffs(env, deps) {
  if (!env || !env.RATE) return { ran: 0 };
  const jobs = await listJobs(env);
  let ran = 0;
  for (const job of jobs) {
    if (job.status === 'done' || job.status === 'cancelled') continue;
    const before = JSON.stringify(job);
    await runJob(env, job, deps);
    if (JSON.stringify(job) !== before) { await env.RATE.put('oneoff:' + job.id, JSON.stringify(job), { expirationTtl: 60 * 86400 }); ran++; }
  }
  return { ran };
}

/* POST /api/oneoff {admin_key, action:'create'|'list'|'cancel', …} */
export async function handleOneoff(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!d.isAdmin(env, b.admin_key)) return d.deny(403, 'bad-admin-key', origin);
  if (!env.RATE) return d.deny(503, 'not-configured', origin);
  if (b.action === 'create') {
    const r = await createJob(env, b);
    if (!r.ok) return d.deny(400, r.error, origin);
    await d.logEvent(env, { area: 'שליחה', action: 'שליחה מתוזמנת נקבעה', ok: true, token: r.job.token, detail: `${r.job.kind} · ${r.job.at} · ${r.job.items.length || 'כל האורחים'} · ${r.job.note}` }).catch(() => {});
    return d.okJson({ ok: true, job: r.job }, origin);
  }
  if (b.action === 'cancel') {
    const k = 'oneoff:' + String(b.id || '');
    const j = JSON.parse((await env.RATE.get(k)) || 'null');
    if (!j) return d.deny(404, 'unknown-job', origin);
    if (j.status !== 'done') { j.status = 'cancelled'; await env.RATE.put(k, JSON.stringify(j), { expirationTtl: 60 * 86400 }); }
    return d.okJson({ ok: true, job: j }, origin);
  }
  const jobs = await listJobs(env);
  return d.okJson({ ok: true, jobs: jobs.map(j => ({ ...j, results: undefined, tally: tally(j) })) }, origin);
}
