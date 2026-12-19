/* 19/12 (Richard): "when the monday charge fails, leads enter ishur's own system,
   not only a mirror of monday".

   Every new lead (site form, Meta instant form, first WhatsApp to 4499) passes
   noteLead() in index.js. Before this module it wrote KV lead:<phone> (45 days)
   and then waited on monday with no time limit: a monday that hangs held the
   Meta pull and the Slack ping behind it, and a monday that refuses lost the
   board item for good (the failure was only logged).

   Now, in this order:
     1. ownLead()        the lead is written to ishur's own CRM table (store.js
                         'leads', id L<phone>) — the list /api/crm/leads serves.
                         Fills blanks only; never changes a status the team set.
     2. mirrorOrQueue()  monday gets MIRROR_MS at most. Refused or slow → the
                         lead waits in KV mmq:<phone> and the 10-minute cron
                         tries again (drainMirrorQueue), up to MAX_TRIES, by
                         phone, so a retry never makes a second item.
   Nothing here sends a WhatsApp, places a call, or posts to Slack. */

export const MIRROR_MS = 8000;
export const MAX_TRIES = 288;               // 48 hours of 10-minute ticks
const Q = 'mmq:';
const QTTL = 14 * 86400;

export function withTimeout(p, ms, label = 'timeout') {
  let t;
  return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(label + ' ' + ms + 'ms')), ms); })]).finally(() => clearTimeout(t));
}

/* the own-store row for this lead: blanks only, the team's fields are never touched */
export function ownLeadPatch(had, phone, rec, source, now) {
  const p = { id: 'L' + phone };
  if (!had) Object.assign(p, { phone, status: 'new', tags: [], created_at: rec.at || now, source });
  for (const [k, v] of [['name', rec.name], ['occasion', rec.occasion], ['email', rec.email]]) if (v && !(had && had[k])) p[k] = String(v).slice(0, 80);
  p.last_inbound_at = now;
  return p;
}

export async function ownLead(store, phone, rec, source, now = new Date().toISOString()) {
  if (!store) return { ok: false, why: 'no-store' };
  const had = await store.get('leads', 'L' + phone);
  const row = await store.upsert('leads', ownLeadPatch(had, phone, rec, source, now));
  return { ok: true, created: !had, id: row && row.id };
}

/* monday within MIRROR_MS, else queued. Returns upsert's {ok,id,created} or {ok:false, queued:true, why}. */
export async function mirrorOrQueue(env, phone, rec, upsert, { ms = MIRROR_MS } = {}) {
  let r = null, why = '';
  try { r = await withTimeout(upsert(env, phone, rec), ms, 'monday'); }
  catch (e) { why = String((e && e.message) || e).slice(0, 200); }
  if (r && r.ok) { await env.RATE.delete(Q + phone).catch(() => {}); return r; }
  if (r && r.why === 'no-token') return r;
  why = why || (r && r.why) || 'failed';
  const prev = await kvJson(env, Q + phone);
  await env.RATE.put(Q + phone, JSON.stringify({ rec, tries: (prev && prev.tries) || 0, first: (prev && prev.first) || new Date().toISOString(), why }), { expirationTtl: QTTL }).catch(() => {});
  return { ok: false, queued: true, why };
}

/* the 10-minute cron: every queued lead gets one more try. A list() that lags
   only delays a retry by a tick; nothing here is counted from it. */
export async function drainMirrorQueue(env, upsert, { ms = MIRROR_MS, max = 25, onGiveUp } = {}) {
  if (!env || !env.RATE || !env.MONDAY_API_TOKEN) return { ok: false, why: 'no-token' };
  const keys = ((await env.RATE.list({ prefix: Q, limit: max }).catch(() => null)) || {}).keys || [];
  const out = { tried: 0, done: 0, left: 0, gave_up: 0 };
  for (const { name } of keys) {
    const phone = name.slice(Q.length), q = await kvJson(env, name);
    if (!q) continue;
    out.tried++;
    let r = null;
    try { r = await withTimeout(upsert(env, phone, q.rec || {}), ms, 'monday'); } catch (e) { r = { ok: false, why: String((e && e.message) || e) }; }
    if (r && r.ok) { await env.RATE.delete(name).catch(() => {}); out.done++; continue; }
    const tries = (Number(q.tries) || 0) + 1;
    if (tries >= MAX_TRIES) { await env.RATE.delete(name).catch(() => {}); out.gave_up++; if (onGiveUp) await onGiveUp(phone, q).catch(() => {}); continue; }
    await env.RATE.put(name, JSON.stringify({ ...q, tries, why: (r && r.why) || 'failed' }), { expirationTtl: QTTL }).catch(() => {});
    out.left++;
    if (r && /timeout|5\d\d|fetch/.test(String(r.why))) break;   // monday is down: stop, the next tick tries again
  }
  return { ok: true, ...out };
}

async function kvJson(env, k) { try { return JSON.parse(await env.RATE.get(k)); } catch { return null; } }
