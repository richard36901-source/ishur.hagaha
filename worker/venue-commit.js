/* The number a client committed to the venue (Richard 20/11/2026): the sixth tile of the board's status grid.
   The client types what they promised the hall; next to it the board shows how many we would recommend, and a tick
   when the two agree. KV: venuecommit:<token> = the number.

   28/11 Richard: the recommendation is simply 30% fewer than everyone invited (people, not records): round(invited × 0.7).
   It is shown as soon as there is a guest list. */
export const RECOMMEND_SHARE = 0.7, MAX_COMMIT = 5000;

export function recommend(t = {}) {
  const num = v => Math.max(0, Number(v) || 0);
  const yes = num(t.confirmed_seats != null ? t.confirmed_seats : t.confirmed);
  const maybe = num(t.undecided_seats != null ? t.undecided_seats : t.undecided);
  const wait = num(t.pending_seats != null ? t.pending_seats : t.pending);
  const no = num(t.declined_seats != null ? t.declined_seats : t.declined);
  const sched = num(t.scheduled_seats != null ? t.scheduled_seats : t.scheduled);   /* 29/11: not sent yet (scheduled.js) — still invited */
  const all = yes + maybe + wait + no + sched;
  const ready = all > 0;
  return { ready, n: ready ? Math.round(all * RECOMMEND_SHARE) : null };
}
/* agrees = within 5 people or 5%, whichever is larger */
export function fits(commit, rec) {
  if (!(commit > 0) || !(rec > 0)) return false;
  return Math.abs(commit - rec) <= Math.max(5, Math.round(rec * 0.05));
}
export function parseCommit(v) {
  if (v === '' || v == null) return 0;                       /* empty clears it */
  const n = Number(String(v).trim());
  return Number.isInteger(n) && n >= 0 && n <= MAX_COMMIT ? n : null;
}
/* storage: D1 (APP_DB, table venue_commits) when bound, so a save or a clear reads back at once (KV may serve a cached
   read for a minute); KV otherwise */
export async function readCommit(env, token) {
  try {
    if (env.APP_DB) { const r = await env.APP_DB.prepare('SELECT n FROM venue_commits WHERE token = ?').bind(token).first(); return r && r.n > 0 ? Number(r.n) : null; }
    const n = parseInt(await env.RATE.get('venuecommit:' + token), 10); return n > 0 ? n : null;
  } catch { return null; }
}
export async function writeCommit(env, token, n) {
  if (env.APP_DB) {
    if (n > 0) await env.APP_DB.prepare('INSERT INTO venue_commits (token, n, at) VALUES (?,?,?) ON CONFLICT(token) DO UPDATE SET n = excluded.n, at = excluded.at').bind(token, n, new Date().toISOString()).run();
    else await env.APP_DB.prepare('DELETE FROM venue_commits WHERE token = ?').bind(token).run();
    return;
  }
  if (n > 0) await env.RATE.put('venuecommit:' + token, String(n), { expirationTtl: 400 * 86400 });
  else await env.RATE.delete('venuecommit:' + token);
}
/* what /api/status hands the board */
export async function venueFor(env, token, totals) {
  const rec = recommend(totals), commit = await readCommit(env, token);
  const diff = commit && rec.n != null ? commit - rec.n : null;
  return { commit, recommended: rec.n, ready: rec.ready, ok: commit != null && rec.n != null ? fits(commit, rec.n) : null, diff };
}
