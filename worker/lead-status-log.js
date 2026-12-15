/* ============================================================================
   ishur.io · lead-status-log.js · when did a lead's status change (05/12/2026)
   ----------------------------------------------------------------------------
   Richard: "how much time passed until it closed or moved to 'not relevant'".
   monday keeps only the CURRENT status in the columns we read, so from the day
   this is deployed every status change our worker sees is written down here:
     · the monday webhook (/webhooks/monday-leads)        via 'webhook', exact
     · an edit from the leads screen (editLead)           via 'screen',  exact
     · the healing read of the board (reconcileLeads)     via 'recon',   approximate
       (x:1 — the time is monday's "last updated" of the item, or the read time)
   Nothing is written to monday, nothing is sent.

   KV (append-only, one key per change, so two webhooks landing together cannot
   drop each other; everything rides in the list() metadata, so a read is a
   listing and no get):
     lsc:<itemId>:<ms>   '1'   metadata {i, f, t, at, v, x?}   no expiry
     lsc:since           <ms>  the first moment this log was live
   A lead seen for the first time is never logged: the first run after a deploy
   must not stamp "closed now" on every lead that closed long ago.
   ========================================================================== */
export const SLOG = 'lsc:';
export const SLOG_SINCE = 'lsc:since';

/* AUT-1236: whoever wants to know about a status change on the board registers here (index.js offers it to Meta).
   Called after the change is written down; it can never fail the log. */
let boardStatusHook = null;
export function onBoardStatus(fn) { boardStatusHook = typeof fn === 'function' ? fn : null; }

export async function logStatus(env, itemId, from, to, { now = Date.now(), at = 0, via = '', approx = false } = {}) {
  const id = String(itemId || '').replace(/\D/g, ''), f = String(from || '').trim(), t = String(to || '').trim();
  if (!env || !env.RATE || !id || !t || f === t) return false;
  const when = Number(at) > 0 ? Number(at) : now;
  try {
    await env.RATE.put(SLOG + id + ':' + when, '1', { metadata: { i: id, f: f.slice(0, 40), t: t.slice(0, 40), at: when, v: String(via || ''), ...(approx ? { x: 1 } : {}) } });
    if (boardStatusHook) { try { await boardStatusHook(env, { itemId: id, from: f, to: t, via: String(via || '') }); } catch {} }
    return true;
  } catch { return false; }
}
/* the moment the log went live, written once */
export async function markSince(env, now = Date.now()) {
  if (!env || !env.RATE) return 0;
  try {
    const had = Number(await env.RATE.get(SLOG_SINCE)) || 0;
    if (had) return had;
    await env.RATE.put(SLOG_SINCE, String(now));
    return now;
  } catch { return 0; }
}
/* → { entries:[{i,f,t,at,v,x}] oldest first, since, complete } */
export async function readStatusLog(env) {
  const out = { entries: [], since: 0, complete: true };
  if (!env || !env.RATE || !env.RATE.list) return out;
  let cursor;
  for (let page = 0; page < 10; page++) {
    const pg = await env.RATE.list({ prefix: SLOG, cursor, limit: 1000 }).catch(() => null);
    if (!pg) { out.complete = false; break; }
    for (const k of pg.keys || []) { const m = k.metadata; if (m && m.i && m.t && Number(m.at) > 0) out.entries.push({ i: String(m.i), f: String(m.f || ''), t: String(m.t), at: Number(m.at), v: String(m.v || ''), x: m.x ? 1 : 0 }); }
    if (pg.list_complete || !pg.cursor) break;
    cursor = pg.cursor; if (page === 9) out.complete = false;
  }
  out.entries.sort((a, b) => a.at - b.at);
  out.since = Number(await env.RATE.get(SLOG_SINCE).catch(() => 0)) || 0;
  return out;
}
