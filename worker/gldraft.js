/* 02/12 (Richard): the list a client types into upload.html used to live only in that browser, so a cleared
   browser or a second device started from nothing. The same draft is now kept here per event token
   (gldraft:<token>, 180 days): the page saves it as the client types and reads it back on load, from any device.
   It is a draft only: nothing reaches the guest sheet until the client confirms the list, as before.
   POST /api/guest-draft {token, action:'get'} → {ok, draft|null}
   POST /api/guest-draft {token, action:'put', draft:{v:1, at, rows:[{name, phone, count}]}} → {ok, at, n}
   An empty list deletes the draft. The event token is the key, as on every other upload-page route. */
const TOKEN_RE = /^[0-9a-f-]{36}$/;
const MAX_ROWS = 3000, TTL = 180 * 86400;

export function cleanDraft(d, now = Date.now()) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.rows)) return null;
  const rows = [];
  for (const r of d.rows) {
    if (!r || typeof r !== 'object') continue;
    const name = String(r.name || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 80);
    const phone = String(r.phone || '').replace(/[^\d+\-() ]/g, '').trim().slice(0, 24);
    if (!name && !phone) continue;
    const c = Math.floor(Number(r.count));
    rows.push({ name, phone, count: c >= 1 && c <= 99 ? c : 1 });
    if (rows.length >= MAX_ROWS) break;
  }
  const at = Number(d.at);
  /* a clock far in the future would pin this copy as "newest" for good */
  return { v: 1, at: at > 0 && at <= now + 300e3 ? at : now, rows };
}

export async function handleGuestDraft(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  const token = String(b.token || '').trim();
  if (!TOKEN_RE.test(token) || !(await d.tokenRecord(env, token))) return d.deny(404, 'unknown-token', origin);
  if (!env.RATE) return d.deny(503, 'kv-not-bound', origin);
  const key = 'gldraft:' + token;
  if (b.action === 'get') {
    let cur = null; try { cur = JSON.parse((await env.RATE.get(key)) || 'null'); } catch {}
    return d.okJson({ ok: true, draft: cur && Array.isArray(cur.rows) && cur.rows.length ? cur : null }, origin);
  }
  if (b.action !== 'put') return d.deny(400, 'bad-action', origin);
  if (await d.overBudget(env, 'rl:gldraft:' + token, 900, 3600)) return d.deny(429, 'slow-down', origin);
  const c = cleanDraft(b.draft);
  if (!c) return d.deny(400, 'bad-draft', origin);
  if (!c.rows.length) { await env.RATE.delete(key).catch(() => {}); return d.okJson({ ok: true, at: c.at, n: 0, cleared: true }, origin); }
  await env.RATE.put(key, JSON.stringify(c), { expirationTtl: TTL });
  return d.okJson({ ok: true, at: c.at, n: c.rows.length }, origin);
}
