/* 13/12 (Richard, first event with our hostesses: "מסמנים הגיע וזה לא מתעדכן"): the board read the check-in marks under
   the full KV key while kvPrefix hands them back by guest id, so every guest showed 0. One place now turns the stored
   marks into what the board shows.
   KV list() also lags its own writes (up to a minute), so each mark is kept a second time in one small record of the
   last minutes (arrnew:<token>); a mark in it wins over the listed value, a 0 in it hides a key that list() still shows. */
export const ARR_RECENT_MS = 10 * 60 * 1000;

/* listed: { <guest id>: '<n>' } · recent: { <guest id>: { n, at } } → { byId, total, people } */
export function arrivedView(listed, recent, now = Date.now()) {
  const byId = {};
  for (const [id, v] of Object.entries(listed || {})) { const n = parseInt(v, 10) || 0; if (n > 0) byId[id] = n; }
  for (const [id, r] of Object.entries(recent || {})) {
    if (!r || now - (Number(r.at) || 0) > ARR_RECENT_MS) continue;
    const n = parseInt(r.n, 10) || 0;
    if (n > 0) byId[id] = n; else delete byId[id];
  }
  let total = 0, people = 0;
  for (const n of Object.values(byId)) { total += n; people++; }
  return { byId, total, people };
}

/* the record after one more mark: old entries dropped, this one added */
export function arrivedRecentAdd(recent, gid, n, now = Date.now()) {
  const out = {};
  for (const [id, r] of Object.entries(recent || {})) if (r && now - (Number(r.at) || 0) <= ARR_RECENT_MS) out[id] = r;
  out[gid] = { n: parseInt(n, 10) || 0, at: now };
  return out;
}

export async function arrivedRecentOf(env, token) {
  try { return JSON.parse(await env.RATE.get('arrnew:' + token) || 'null') || {}; } catch { return {}; }
}
export async function arrivedRecentPut(env, token, gid, n) {
  const next = arrivedRecentAdd(await arrivedRecentOf(env, token), gid, n);
  await env.RATE.put('arrnew:' + token, JSON.stringify(next), { expirationTtl: 3600 }).catch(() => {});
}
