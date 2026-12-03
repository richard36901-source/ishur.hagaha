/* 02/12 (Richard): the list a client types into upload.html used to live only in that browser, so a cleared
   browser or a second device started from nothing. The same draft is now kept here per event token
   (gldraft:<token>, 180 days): the page saves it as the client types and reads it back on load, from any device.
   It is a draft only: nothing reaches the guest sheet until the client confirms the list, as before.
   POST /api/guest-draft {token, action:'get'} → {ok, draft|null}
   POST /api/guest-draft {token, action:'put', draft:{v:1, at, rows:[{name, phone, count}]}} → {ok, at, n}
   An empty list deletes the draft only with clear:true (the reset button); the erased list stays in gldraftbak:<token>
   and {action:'restore'} brings it back. The event token is the key, as on every other upload-page route. */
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

/* erased, or 3+ rows and at least half of the list gone in one save */
export function shrinks(before, after) { return before > 0 && (after === 0 || (before - after >= 3 && after * 2 <= before)); }

export async function handleGuestDraft(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  const token = String(b.token || '').trim();
  if (!TOKEN_RE.test(token) || !(await d.tokenRecord(env, token))) return d.deny(404, 'unknown-token', origin);
  if (!env.RATE) return d.deny(503, 'kv-not-bound', origin);
  const key = 'gldraft:' + token;
  const bakKey = 'gldraftbak:' + token;
  const read = async k => { try { const v = JSON.parse((await env.RATE.get(k)) || 'null'); return v && Array.isArray(v.rows) && v.rows.length ? v : null; } catch { return null; } };
  if (b.action === 'get') {
    const cur = await read(key);
    /* 03/12: when nothing is saved but an erased list is kept, the page offers to bring it back */
    const bak = cur ? null : await read(bakKey);
    return d.okJson({ ok: true, draft: cur, backup: bak ? { n: bak.rows.length, at: bak.at } : null }, origin);
  }
  if (b.action === 'restore') {
    const bak = await read(bakKey);
    if (!bak) return d.okJson({ ok: true, draft: null }, origin);
    bak.at = Date.now();
    await env.RATE.put(key, JSON.stringify(bak), { expirationTtl: TTL });
    return d.okJson({ ok: true, draft: bak }, origin);
  }
  if (b.action !== 'put') return d.deny(400, 'bad-action', origin);
  if (await d.overBudget(env, 'rl:gldraft:' + token, 900, 3600)) return d.deny(429, 'slow-down', origin);
  const c = cleanDraft(b.draft);
  if (!c) return d.deny(400, 'bad-draft', origin);
  /* 03/12 (Revital): an empty list from the page erased 12 typed guests. An empty list now changes nothing unless
     the client pressed reset (clear:true), and a list that is erased or shrinks sharply is kept as a backup first. */
  const prev = await read(key);
  /* lists of 1-2 rows still follow the 02/12 rule (empty deletes); they are backed up below all the same */
  if (!c.rows.length && b.clear !== true && prev && prev.rows.length >= 3) return d.okJson({ ok: true, at: c.at, n: prev.rows.length, kept: true }, origin);
  if (prev && shrinks(prev.rows.length, c.rows.length)) await env.RATE.put(bakKey, JSON.stringify(prev), { expirationTtl: TTL }).catch(() => {});
  if (!c.rows.length) { await env.RATE.delete(key).catch(() => {}); return d.okJson({ ok: true, at: c.at, n: 0, cleared: true }, origin); }
  await env.RATE.put(key, JSON.stringify(c), { expirationTtl: TTL });
  return d.okJson({ ok: true, at: c.at, n: c.rows.length }, origin);
}
