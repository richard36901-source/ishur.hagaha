/* ============================================================================
   ishur.io · audit.js · the full audit trail ("יומן ביקורת")
   ----------------------------------------------------------------------------
   Richard, 22/10/2026: "ממש מא ועד ת בלי לפספס דבר" — one record for every
   thing that happens in the business, so we can prove later what a client
   did and when, find out what went wrong at every step, and hand a lawyer
   an export that verifies itself.

   This file owns:
     §1  record()    — the ONE writer. Every stream()/logEvent()/tap ends here.
                       Adds id, server time, request context (ip/country/ua),
                       and a SHA-256 hash of the content.
     §2  context()   — pulls ip/country/user-agent out of a Request.
     §3  calls       — keeps a call's transcript + recording bytes (Retell
                       deletes recordings after a while; we don't).
     §4  cron jobs   — job() wraps every scheduled task: start/end/duration/
                       error, so "what did the worker do at 09:10" is answerable.
     §5  export      — query + CSV/JSON with per-row verification.
     §6  daily root  — a hash over the whole day's records, anchored in Slack
                       (an external copy nobody can rewrite quietly).
     §7  sheet mirror— hourly append of the last hour to the "ביקורת" tab.

   Storage (KV, binding RATE):
     stream:<YYYYMMDD>:<ms>:<rand>  one record, 400 days (live.html reads these)
     rec:<call_id>                  recording bytes (audio/wav|mp3), 400 days
     recmeta:<call_id>              {at, phone, agent, mime, bytes, name}
     auditroot:<YYYYMMDD>           {root, count, at}
     auditmirror:<YYYYMMDD>         last ms mirrored to the sheet

   Record shape (every field always present, '' or null when unknown):
     { id, at, ts, kind, area, action, ok, review, token, phone,
       ip, country, ua, detail, data, hash }
   kind ∈ client | guest | wa_out | wa_status | wa_in | call | pay | meta |
          cron | admin | slack | event | system
   ========================================================================== */

import { bumpFromAudit } from './counters.js';
import { sha256Hex, safeEqual } from './lib.js';

export const AUDIT_TTL = 400 * 86400;

/* human explanations, shown in live.html's legend and in the export header */
export const KIND_INFO = {
  client:    { he: 'לקוח',     desc: 'פעולה של לקוח בלוח הבקרה, כולל כל פתיחה/צפייה. נשמרים IP, מדינה, דפדפן והקלט המלא.' },
  guest:     { he: 'אורח',     desc: 'אורח ענה בכפתור/בקישור, נרשם מהקישור, או סומן ביום האירוע.' },
  wa_out:    { he: 'יוצאת',    desc: 'הודעת וואטסאפ שיצאה מאיתנו: למי, מאיזה מספר, איזו תבנית/טקסט, מזהה ההודעה אצל מטא.' },
  wa_status: { he: 'מסירה',    desc: 'מטא דיווחה על הודעה שיצאה: נמסרה / נקראה / נכשלה (עם קוד השגיאה של מטא).' },
  wa_in:     { he: 'נכנסת',    desc: 'הודעה נכנסת מאורח, לקוח או ליד, והטקסט המלא.' },
  call:      { he: 'שיחה',     desc: 'שיחה של שיר/נועה: למי, משך, תוצאה, התמלול המלא וקישור להקלטה.' },
  pay:       { he: 'תשלום',    desc: 'תשלום שהתקבל (Grow), חשבונית שהונפקה, שדרוג/תוספת.' },
  meta:      { he: 'מטא',      desc: 'כל מה שמטא החליטה: אישור/דחיית תבנית, איכות מספר, מגבלות שליחה, אימות עסק.' },
  cron:      { he: 'וורקר',    desc: 'ריצה אוטומטית של הוורקר: איזו משימה רצה, מה בדקה, מה עשתה, כמה זמן לקח, אם נפלה.' },
  admin:     { he: 'אדמין',    desc: 'פעולה של ריצארד/שלו/Claude דרך ה-API או מסכי האדמין.' },
  lead:      { he: 'לידים',    desc: 'כל מה שקורה לליד במאנדיי: הערה שנרשמה (למשל "חייגתי, לא ענה"), שינוי סטטוס/בעלים, ליד חדש. מי עשה, מתי.' },
  slack:     { he: 'סלאק',     desc: 'הודעה שהמערכת שלחה לסלאק (התראות, דוחות).' },
  event:     { he: 'יומן',     desc: 'רשומת יומן המערכת (הטאב "יומן מערכת" בגיליון): פעולות, כשלים, דברים שדורשים בדיקה.' },
  system:    { he: 'מערכת',    desc: 'פריסת גרסה, שגיאה לא צפויה, דברים של התשתית עצמה.' },
};

/* ── §2 request context ───────────────────────────────────────────────────── */
export function context(request) {
  if (!request || !request.headers) return { ip: '', country: '', ua: '' };
  /* Cloudflare's coarse geolocation of the IP (city/region level, no GPS):
     lawful as security/audit logging under Israel's privacy regulations when
     it is disclosed in the privacy policy and kept for a stated purpose. */
  const cf = request.cf || {};
  return {
    ip: request.headers.get('cf-connecting-ip') || '',
    country: request.headers.get('cf-ipcountry') || '',
    ua: String(request.headers.get('user-agent') || '').slice(0, 240),
    geo: [cf.city, cf.region].filter(Boolean).join(', ') + (cf.asOrganization ? ' · ' + cf.asOrganization : '') + (cf.timezone ? ' · ' + cf.timezone : ''),
  };
}

function ilDay(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(d).replace(/-/g, '');
}

/* the hash covers everything except the hash itself; field order is fixed so
   a verifier can recompute it from an export */
export function hashInput(r) {
  return JSON.stringify([r.id, r.at, r.kind, r.area, r.action, r.ok, r.review, r.token, r.phone, r.ip, r.country, r.ua, r.detail, r.data, r.event || null, r.guest || null, r.geo || '', r.cost || 0]);
}

/* ── §1b enrichment (Richard 22/10: "איזה אירוע, איזה לקוח, איזה אורח") ─────
   evmeta:<token>  = { event, occasion, date, time, venue, city, client, client_phone, plan, tier, cancelled }
   gmap:<token>    = { "<phone>": { id, name, seats, rsvp, table, group } }
   refreshMeta() rebuilds both every 10 minutes from the sheet snapshot (one
   read for everything), so record() costs at most two KV gets. */
export async function refreshMeta(env, raw) {
  if (!env.RATE || !raw) return { events: 0 };
  const evs = ((raw.events && raw.events.values) || []).filter(r => /^[0-9a-f-]{36}$/.test(String((r || [])[1] || '').trim()));
  const guests = ((raw.guests && raw.guests.values) || []);
  const byTok = {};
  for (const g of guests) { const t = String((g || [])[28] || '').trim(); if (!t) continue; const ph = String(g[4] || '').replace(/\D/g, '').replace(/^0/, '972'); if (!ph) continue; (byTok[t] = byTok[t] || {})[ph] = { id: String(g[2] || '').trim(), name: String(g[3] || '').trim(), seats: String(g[13] || g[5] || '').trim(), rsvp: String(g[15] || '').trim(), table: String(g[30] || '').trim(), call: String(g[21] || '').trim() }; }
  let n = 0;
  for (const r of evs) {
    const c = i => String(r[i] ?? '').trim();
    const tok = c(1);
    const meta = { event: c(34) || c(2), occasion: c(5), date: c(6).slice(0, 10), time: c(36), venue: c(4), city: c(37), client: c(2), client_phone: c(3), plan: c(31) || '', tier: c(32) || '', paid: c(8) || '', cancelled: c(27) === 'כן', invite_date: c(39), reminder_date: c(40) };
    await env.RATE.put('evmeta:' + tok, JSON.stringify(meta), { expirationTtl: 2 * 86400 }).catch(() => {});
    await env.RATE.put('gmap:' + tok, JSON.stringify(byTok[tok] || {}), { expirationTtl: 2 * 86400 }).catch(() => {});
    n++;
  }
  return { events: n };
}
async function enrich(env, r) {
  if (!r.token || r.token.length < 36) return;
  try {
    const em = JSON.parse((await env.RATE.get('evmeta:' + r.token)) || 'null');
    if (em) r.event = em;
    if (r.phone) { const gm = JSON.parse((await env.RATE.get('gmap:' + r.token)) || 'null'); if (gm && gm[r.phone]) r.guest = gm[r.phone]; }
  } catch {}
}

/* ── §1 the writer ─────────────────────────────────────────────────────────
   rec: { kind, area, action, ok, review, token, phone, detail, data|extra, req }
   Never throws. Returns the record (with id) or null. */
export async function record(env, rec) {
  if (!env || !env.RATE) return null;
  try {
    const now = new Date();
    const ms = now.getTime();
    const rand = Math.random().toString(36).slice(2, 6);
    const day = ilDay(now);
    const ctx = rec.req ? context(rec.req) : { ip: String(rec.ip || ''), country: String(rec.country || ''), ua: String(rec.ua || ''), geo: String(rec.geo || '') };
    const data = rec.data && typeof rec.data === 'object' ? rec.data : (rec.extra && typeof rec.extra === 'object' ? rec.extra : null);
    const r = {
      id: `${day}-${ms}-${rand}`,
      at: now.toISOString(),
      ts: ms,
      kind: String(rec.kind || 'event').slice(0, 12),
      area: String(rec.area || '').slice(0, 30),
      action: String(rec.action || '').slice(0, 160),
      ok: rec.ok === undefined ? null : !!rec.ok,
      review: !!rec.review,
      token: String(rec.token || '').slice(0, 36),
      phone: String(rec.phone || '').slice(0, 20),
      ip: ctx.ip, country: ctx.country, ua: ctx.ua, geo: ctx.geo || '',
      detail: String(rec.detail || '').slice(0, 2000),
      cost: Number(rec.cost) > 0 ? Math.round(Number(rec.cost) * 100) / 100 : 0,   /* ₪, what this action cost us (WhatsApp template delivery, call minutes) */
      data: data ? JSON.parse(JSON.stringify(data).slice(0, 12000).replace(/[^\]}"]*$/, '') || 'null') : null,
    };
    if (data && r.data === null) { try { r.data = JSON.parse(JSON.stringify(data)); } catch { r.data = null; } }
    r.event = null; r.guest = null;
    await enrich(env, r);
    r.hash = await sha256Hex(hashInput(r));
    /* 02/11: kind/phone/token ride as list() metadata, so a filtered read
       (kind:'wa_in', phone:…) skips non-matching records without a get() */
    await env.RATE.put(`stream:${day}:${ms}:${rand}`, JSON.stringify(r), { expirationTtl: AUDIT_TTL, metadata: streamMeta(r) });
    await bumpFromAudit(env, r).catch(() => {});   /* 03/11 daily counters cnt:<day>:<kind> (counters.js) */
    return r;
  } catch { return null; }
}

/* ── §3 calls: transcript + recording kept forever ─────────────────────────
   Called from the Retell call_analyzed handler. Fetches the recording bytes
   while Retell still serves them and files them under rec:<call_id>.
   name = YYYY-MM-DD_HHMM_05xxxxxxxx_<agent>.<ext>  (Richard: "בצורה מאוד מסודרת") */
export async function keepCall(env, call, meta = {}) {
  if (!env || !env.RATE || !call || !call.call_id) return null;
  const phone = String(call.to_number || call.from_number || '').replace('+', '');
  const agent = meta.agent || ((meta.kind === 'lead') ? 'נועה' : 'שיר');
  const started = call.start_timestamp ? new Date(call.start_timestamp) : new Date();
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(started);
  const g = t => (parts.find(p => p.type === t) || {}).value || '';
  const local = phone.startsWith('972') ? '0' + phone.slice(3) : phone;
  let mime = '', bytes = 0, ext = 'wav';
  /* 18/11 Richard ("שלא נאבד"): the file name carries the event too, and the details ride on the stored object itself
     (R2 customMetadata), so a recording stays identifiable after the 400-day KV record is gone. */
  const tok8 = /^[0-9a-f]{8}/.test(String(meta.token || '')) ? String(meta.token).slice(0, 8) : 'noevent';
  const stamp = `${g('year')}-${g('month')}-${g('day')}_${g('hour')}${g('minute')}`;
  if (call.recording_url) {
    try {
      const r = await (typeof meta.fetch === 'function' ? meta.fetch(call.recording_url) : fetch(call.recording_url));   /* 29/11: a rep call's provider may need its own auth to hand the file over (rep-calls.js) */
      if (r.ok) {
        const buf = await r.arrayBuffer();
        if (buf.byteLength > 0 && buf.byteLength < (Number(meta.max_bytes) || 24 * 1024 * 1024)) {   /* 28/11: a rep's call may run 90 minutes (rep-calls.js passes max_bytes) */
          mime = r.headers.get('content-type') || 'audio/wav';
          ext = /mp3|mpeg/.test(mime) ? 'mp3' : /ogg/.test(mime) ? 'ogg' : 'wav';
          bytes = buf.byteLength;
          /* R2 when bound (cheap, no size worries), KV otherwise */
          if (env.AUDIT_R2) await env.AUDIT_R2.put('rec/' + call.call_id, buf, { httpMetadata: { contentType: mime },
            customMetadata: { name: `${stamp}_${tok8}_${local}_${encodeURIComponent(agent)}.${ext}`, phone, event: tok8, token: String(meta.token || ''), at: started.toISOString(), agent: encodeURIComponent(agent), event_name: encodeURIComponent(String(meta.event_name || '').slice(0, 80)), outcome: encodeURIComponent(String(meta.outcome || '').slice(0, 40)) } });
          else await env.RATE.put('rec:' + call.call_id, buf, { expirationTtl: AUDIT_TTL });
        }
      }
    } catch {}
  }
  const name = `${stamp}_${tok8}_${local}_${agent}.${ext}`;
  /* the transcript and call details next to the audio, forever */
  if (env.AUDIT_R2) await env.AUDIT_R2.put('rec-info/' + call.call_id + '.json', JSON.stringify({ call_id: call.call_id, name, at: started.toISOString(), phone, agent, token: String(meta.token || ''), event_name: String(meta.event_name || ''), outcome: String(meta.outcome || ''), duration_ms: call.duration_ms || 0, disconnection_reason: call.disconnection_reason || '', summary: (call.call_analysis && call.call_analysis.call_summary) || '', transcript: String(call.transcript || '') }), { httpMetadata: { contentType: 'application/json' } }).catch(() => {});
  const recmeta = { at: started.toISOString(), phone, agent, mime, bytes, name, token: String(meta.token || ''), duration_ms: call.duration_ms || (call.end_timestamp && call.start_timestamp ? call.end_timestamp - call.start_timestamp : 0), outcome: String(meta.outcome || '') };
  await env.RATE.put('recmeta:' + call.call_id, JSON.stringify(recmeta), { expirationTtl: AUDIT_TTL }).catch(() => {});
  return { ...recmeta, has_recording: bytes > 0, transcript: String(call.transcript || '') };
}

/* a short-lived signed link so an email can carry downloadable recordings
   without the admin key: /rec/<call_id>?e=<expiry>&s=<sig> */
export async function recordingLink(env, callId, days = 30) {
  const e = Date.now() + days * 86400e3;
  const s = (await sha256Hex(`rec|${callId}|${e}|${env.ADMIN_KEY || ''}`)).slice(0, 32);
  return `https://go.ishur.io/rec/${encodeURIComponent(callId)}?e=${e}&s=${s}`;
}
export async function serveRecording(env, url, isAdmin) {
  const id = decodeURIComponent(url.pathname.replace(/^\/rec\//, ''));
  if (!id || !env.RATE) return new Response('not found', { status: 404 });
  if (!isAdmin) {
    const e = Number(url.searchParams.get('e') || 0), s = String(url.searchParams.get('s') || '');
    if (!e || e < Date.now() || !env.ADMIN_KEY || !safeEqual(s, (await sha256Hex(`rec|${id}|${e}|${env.ADMIN_KEY}`)).slice(0, 32))) return new Response('link expired', { status: 403 });
  }
  let buf = null;
  if (env.AUDIT_R2) { const o = await env.AUDIT_R2.get('rec/' + id).catch(() => null); if (o) buf = await o.arrayBuffer(); }
  if (!buf) buf = await env.RATE.get('rec:' + id, 'arrayBuffer');
  const metaRaw = await env.RATE.get('recmeta:' + id);
  if (!buf) return new Response('no recording', { status: 404 });
  let meta = {}; try { meta = JSON.parse(metaRaw || '{}'); } catch {}
  return new Response(buf, { headers: { 'Content-Type': meta.mime || 'audio/wav', 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(meta.name || id + '.wav')}`, 'Cache-Control': 'private, max-age=3600' } });
}

/* ── §4 cron jobs ──────────────────────────────────────────────────────────
   job(env, 'runPacer', () => runPacer(env)) → one record on finish:
   name, duration, ok/error, and whatever the job returned (trimmed). */
export async function job(env, name, fn, extra = null) {
  const t0 = Date.now();
  let out = null, err = null;
  try { out = await fn(); } catch (e) { err = e; }
  const ms = Date.now() - t0;
  let summary = '';
  try { summary = out === undefined ? '' : JSON.stringify(out).slice(0, 1500); } catch { summary = String(out).slice(0, 300); }
  await record(env, { kind: 'cron', area: 'וורקר', action: `⚙️ ${name} · ${ms} ms${err ? ' · נפל' : ''}`, ok: !err, review: !!err, detail: err ? String(err && err.stack || err).slice(0, 1500) : summary, data: { job: name, ms, ok: !err, ...(extra && typeof extra === 'object' ? extra : {}) } });
  if (err) throw err;
  return out;
}

/* ── §5 export ─────────────────────────────────────────────────────────────
   query: { days (1..400), from 'YYYYMMDD', to 'YYYYMMDD', kind, token, phone, q, limit, since, budget }
   Newest first, and it stops at limit.

   02/11 (Richard: "why can't you see what is written on 4499?"): the old
   reader listed a day oldest→newest and get()-ed EVERY record before it
   filtered by kind. A Worker invocation gets ~10,000 KV operations; on a
   heavy day (10,949 records on 02/11) every get() past that budget threw,
   the .catch turned it into null, and the newest ~1,000 records — everything
   after 14:33Z, including the 17:46 conversation — vanished from the answer
   without a word. Now:
     · the whole day's key list is read first (1 op per 1,000 keys),
     · records are fetched NEWEST first, so a cut drops the oldest, not the
       latest — the thing somebody is looking at right now,
     · kind/phone/token are taken from list() metadata when the record has it
       (written by record() since 02/11), so filtered reads cost no get(),
     · an explicit op budget, and the answer SAYS when it was cut
       (queryEx → { items, truncated, ops, oldest_ts, failed }). */
export function streamMeta(r) {
  return { k: String(r.kind || ''), p: String(r.phone || '').slice(0, 20), t: String(r.token || '').slice(0, 8) };
}
const keyTs = k => Number(String(k.name || '').split(':')[2]) || 0;
export const QUERY_BUDGET = 9000;

export async function query(env, qy = {}) {
  return (await queryEx(env, qy)).items;
}

/* ── 25/11 the KV bill: sealed hour chunks ────────────────────────────────
   A stream record is written once and never changed. Several jobs re-read the
   whole of today every ten minutes (the ops realtime from the notifications
   tick, the plan's "today", the calls day, the hourly counters and mirror):
   about 2,600 reads per query by the evening, ~1M reads a day in all.
   Once an hour is over (+ SEAL_MS for list lag), every record of that hour is
   read ONCE and kept in auditc:<day>:<hour> as {key name: raw value}. A query
   then pays one read per past hour (and nothing when this isolate already
   holds it) plus one read per record of the current hour. The values are the
   same strings get() returns, so every caller parses exactly what it did. */
export const CHUNK_PREFIX = 'auditc:';
export const SEAL_MS = 10 * 60e3;
const CHUNK_TTL = 40 * 86400;
const CHUNK_MEMO_MAX = 40;   /* about one day of hours + the open hour's slots per isolate (a busy hour is ~1 MB) */
const MEMO = new WeakMap();
/* the chunk holds one GROUP: the hour's records of the query's kind (or of every kind, '*'), as list() metadata says.
   It is built only by a query that would have read exactly that set anyway, so building never costs more than before. */
export const chunkKey = (day, hour, group = '*') => `${CHUNK_PREFIX}${day}:${hour}:${group}`;
function memoOf(env) { let m = MEMO.get(env.RATE); if (!m) { m = new Map(); MEMO.set(env.RATE, m); } return m; }
export function _clearChunkMemo(env) { if (env && env.RATE) MEMO.delete(env.RATE); }
/* the bucket a record is kept in: its hour once the hour is sealed, else its 10-minute slot once THAT is sealed
   (inside the open hour the jobs re-read every record each tick; with slots only the last ~20 minutes are read live) */
export const SLOT_MS = 10 * 60e3;
export const slotKey = (day, slot, group = '*') => `${CHUNK_PREFIX}${day}:m${slot}:${group}`;
const SLOT_TTL = 2 * 86400;
function chunkReader(env, day, keys, cand, group, inGroup, res, budget, now = Date.now()) {
  const memo = memoOf(env);
  const bucketOf = k => {
    const ts = keyTs(k), h = Math.floor(ts / 3600e3);
    if ((h + 1) * 3600e3 + SEAL_MS <= now) return 'h' + h;
    const s = Math.floor(ts / SLOT_MS);
    return (s + 1) * SLOT_MS + SEAL_MS <= now ? 'm' + s : null;
  };
  const keyOf = b => (b[0] === 'h' ? chunkKey(day, Number(b.slice(1)), group) : slotKey(day, Number(b.slice(1)), group));
  const count = list => { const m = new Map(); for (const k of list) { const b = bucketOf(k); if (b) m.set(b, (m.get(b) || 0) + 1); } return m; };
  let groupBy = null; const candN = count(cand);
  const namesOf = b => { if (!groupBy) { groupBy = new Map(); for (const k of keys) if (inGroup(k)) { const x = bucketOf(k); if (!x) continue; if (!groupBy.has(x)) groupBy.set(x, []); groupBy.get(x).push(k.name); } } return groupBy.get(b) || []; };
  const remember = (ck, c) => { memo.set(ck, c); while (memo.size > CHUNK_MEMO_MAX) memo.delete(memo.keys().next().value); return c; };
  const fromKv = async ck => { res.kv_chunk_reads = (res.kv_chunk_reads || 0) + 1; try { const c = JSON.parse((await env.RATE.get(ck)) || 'null'); return c && typeof c === 'object' ? c : null; } catch { return null; } };
  const loaded = new Map();
  const load = async b => {
    const ck = keyOf(b);
    if (memo.has(ck)) { const v = memo.get(ck); memo.delete(ck); memo.set(ck, v); return v; }
    if ((candN.get(b) || 0) < 2) return null;   /* one record: a plain read is as cheap */
    let c = await fromKv(ck);
    if (c) return remember(ck, c);
    const names = namesOf(b);
    /* build only when this query reads the whole group of the bucket anyway (no phone / token / since narrowing) */
    if (!names.length || names.length !== candN.get(b)) return null;
    /* an hour that just sealed: put together from its six slots when they are all kept and hold exactly its records */
    const hh = b[0] === 'h' ? Number(b.slice(1)) : -1;
    if (hh >= 0 && (hh + 1) * 3600e3 + SEAL_MS + 2 * 3600e3 > now) {   /* slots exist only for an hour that sealed lately */
      const h = hh, want = new Set(names), merged = {};
      let whole = true;
      for (let s = h * 6; s < h * 6 + 6 && whole; s++) {
        const sk = slotKey(day, s, group);
        const part = memo.has(sk) ? memo.get(sk) : await fromKv(sk);
        if (!part) { whole = names.every(n => Math.floor(keyTs({ name: n }) / SLOT_MS) !== s); continue; }   /* a slot with no record is never kept */
        Object.assign(merged, part);
      }
      if (whole && Object.keys(merged).length === want.size && Object.keys(merged).every(n => want.has(n))) {
        await env.RATE.put(ck, JSON.stringify(merged), { expirationTtl: CHUNK_TTL }).catch(() => {});
        return remember(ck, merged);
      }
    }
    /* a bucket the old read would have been cut inside is not built (the budget below still decides what is answered) */
    if (budget - res.ops < names.length) return null;
    const vals = await Promise.all(names.map(n => env.RATE.get(n).catch(() => undefined)));
    if (vals.some(v => v === undefined)) return null;   /* a failed read: keep nothing; the records are read one by one below */
    c = {}; names.forEach((n, j) => { c[n] = vals[j]; });
    await env.RATE.put(ck, JSON.stringify(c), { expirationTtl: b[0] === 'h' ? CHUNK_TTL : SLOT_TTL }).catch(() => {});
    return remember(ck, c);
  };
  return {
    /* raw values for these keys, undefined where no sealed chunk has the key */
    async values(batch) {
      const bs = [...new Set(batch.map(bucketOf).filter(Boolean))];
      for (const b of bs) if (!loaded.has(b)) loaded.set(b, await load(b));
      return batch.map(k => { const b = bucketOf(k); const c = b && loaded.get(b); return c && Object.prototype.hasOwnProperty.call(c, k.name) ? c[k.name] : undefined; });
    },
  };
}

export async function queryEx(env, qy = {}) {
  const res = { items: [], truncated: false, ops: 0, oldest_ts: null, failed: 0 };
  if (!env.RATE) return res;
  const out = [];
  const limit = Math.max(1, Math.min(20000, Number(qy.limit) || 2000));
  const days = Math.max(1, Math.min(400, Number(qy.days) || 2));
  const budget = Math.max(50, Math.min(QUERY_BUDGET, Number(qy.budget) || QUERY_BUDGET));
  const dayList = [];
  if (qy.from && qy.to) {
    let d = new Date(`${qy.from.slice(0, 4)}-${qy.from.slice(4, 6)}-${qy.from.slice(6, 8)}T12:00:00Z`);
    const end = new Date(`${qy.to.slice(0, 4)}-${qy.to.slice(4, 6)}-${qy.to.slice(6, 8)}T12:00:00Z`);
    while (d <= end && dayList.length < 400) { dayList.push(ilDay(d)); d = new Date(d.getTime() + 86400e3); }
    dayList.reverse();
  } else {
    for (let i = 0; i < days; i++) dayList.push(ilDay(new Date(Date.now() - i * 86400e3)));
  }
  const tokPrefix = qy.token ? String(qy.token).slice(0, 8) : '';
  const needle = qy.q ? String(qy.q).toLowerCase() : '';
  const since = Number(qy.since) || 0;
  /* a record whose metadata already says "not this kind/phone/token" is skipped unread */
  const metaSkip = (m) => {
    if (!m || typeof m !== 'object') return false;
    if (qy.kind && m.k && m.k !== qy.kind) return true;
    if (qy.phone && m.p !== undefined && m.p !== String(qy.phone)) return true;
    if (tokPrefix && m.t !== undefined && m.t !== tokPrefix) return true;
    return false;
  };
  for (const day of dayList) {
    const keys = [];
    let cursor; let pages = 0;
    do {
      if (res.ops >= budget) { res.truncated = true; break; }
      res.ops++;
      const page = await env.RATE.list({ prefix: `stream:${day}:`, limit: 1000, cursor }).catch(() => null);
      if (!page) { res.truncated = true; cursor = null; break; }
      for (const k of page.keys || []) keys.push(k);
      cursor = page.list_complete ? null : page.cursor; pages++;
    } while (cursor && pages < 100);
    if (cursor) res.truncated = true;
    const cand = keys.filter(k => (!since || keyTs(k) > since) && !metaSkip(k.metadata)).sort((a, b) => keyTs(b) - keyTs(a));
    /* 25/11 the KV bill: a past hour's records come from one sealed chunk (chunkReader above), not one read each */
    const group = qy.kind ? String(qy.kind) : '*';
    const inGroup = k => !(qy.kind && k.metadata && typeof k.metadata === 'object' && k.metadata.k && k.metadata.k !== qy.kind);
    const chunks = chunkReader(env, day, keys, cand, group, inGroup, res, budget);
    for (let i = 0; i < cand.length && out.length < limit; i += 50) {
      const room = budget - res.ops;
      if (room <= 0) { res.truncated = true; break; }
      /* the budget counts every record processed, served from a chunk or read — exactly as before, so a caller is cut
         at the same record as before; only the KV reads behind it are fewer */
      const batch = cand.slice(i, i + Math.min(50, room));
      res.ops += batch.length;
      const got = await chunks.values(batch);   /* undefined = not in a chunk */
      const fetchIdx = []; batch.forEach((k, j) => { if (got[j] === undefined) fetchIdx.push(j); });
      const fetched = await Promise.all(fetchIdx.map(j => env.RATE.get(batch[j].name).catch(() => undefined)));
      const vals = batch.map((_, j) => got[j]); fetchIdx.forEach((j, x) => { vals[j] = fetched[x]; });
      for (let j = 0; j < vals.length; j++) {
        res.oldest_ts = keyTs(batch[j]);
        if (vals[j] === undefined) { res.failed++; res.truncated = true; continue; }
        if (!vals[j]) continue;
        let r; try { r = JSON.parse(vals[j]); } catch { continue; }
        if (!r.id) { const p = batch[j].name.split(':'); r.id = `${p[1]}-${p[2]}-${p[3]}`; r.ts = Number(p[2]); }
        if (!r.ts) r.ts = keyTs(batch[j]);
        if (qy.kind && r.kind !== qy.kind) continue;
        if (tokPrefix && String(r.token || '').slice(0, 8) !== tokPrefix) continue;
        if (qy.phone && String(r.phone || '') !== String(qy.phone)) continue;
        if (needle && (JSON.stringify(r).toLowerCase().indexOf(needle) < 0)) continue;
        out.push(r);
      }
      if (batch.length < 50 && i + batch.length < cand.length) { res.truncated = true; break; }
    }
    if (out.length >= limit || res.truncated) break;
  }
  out.sort((a, b) => b.ts - a.ts);
  res.items = out.slice(0, limit);
  return res;
}

export async function verifyRows(rows) {
  for (const r of rows) {
    if (!r.hash) { r.verified = null; continue; }      // written before hashing existed
    r.verified = (await sha256Hex(hashInput(r))) === r.hash;
  }
  return rows;
}

const CSV_HEAD = ['id', 'at_utc', 'at_israel', 'kind', 'kind_he', 'area', 'action', 'ok', 'review', 'token', 'event', 'occasion', 'event_date', 'client', 'client_phone', 'phone', 'guest_name', 'guest_id', 'guest_rsvp', 'guest_seats', 'ip', 'country', 'location', 'user_agent', 'detail', 'data', 'cost_ils', 'hash', 'verified'];
export function toCsv(rows) {
  const esc = v => '"' + String(v == null ? '' : (typeof v === 'object' ? JSON.stringify(v) : v)).replace(/"/g, '""') + '"';
  const lines = [CSV_HEAD.join(',')];
  for (const r of rows) {
    const e = r.event || {}, g = r.guest || {};
    lines.push([r.id, r.at, new Date(r.ts).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' }), r.kind, (KIND_INFO[r.kind] || {}).he || r.kind, r.area, r.action, r.ok, r.review, r.token, e.event, e.occasion, e.date, e.client, e.client_phone, r.phone, g.name, g.id, g.rsvp, g.seats, r.ip, r.country, r.geo, r.ua, r.detail, r.data, r.cost || 0, r.hash, r.verified === null ? 'n/a' : (r.verified ? 'yes' : 'NO')].map(esc).join(','));
  }
  return '﻿' + lines.join('\n');
}

/* ── §6 daily root ─────────────────────────────────────────────────────────
   root = sha256 of all the day's hashes in time order. Stored and posted to
   Slack, so a later export can be checked against a copy we don't control. */
export async function dailyRoot(env, day) {
  const rows = (await query(env, { from: day, to: day, limit: 20000 })).sort((a, b) => a.ts - b.ts);
  const root = await sha256Hex(rows.map(r => r.hash || r.id).join('\n'));
  const rec = { root, count: rows.length, at: new Date().toISOString() };
  await env.RATE.put('auditroot:' + day, JSON.stringify(rec), { expirationTtl: AUDIT_TTL }).catch(() => {});
  return rec;
}

/* ── §7 sheet mirror ───────────────────────────────────────────────────────
   Appends every record since the last mirror to the "ביקורת" tab. The caller
   passes the sheet writer (so this file stays free of Make/Sheets details). */
export const MIRROR_TAB = 'ביקורת';
export const MIRROR_HEAD = ['מזהה', 'זמן (ישראל)', 'סוג', 'תחום', 'פעולה', 'תקין', 'לבדיקה', 'טוקן', 'אירוע', 'סוג אירוע', 'תאריך אירוע', 'לקוח', 'טלפון לקוח', 'טלפון', 'אורח', 'מזהה אורח', 'מצב אורח', 'כמות', 'IP', 'מדינה', 'מיקום', 'דפדפן', 'פירוט', 'נתונים', 'עלות ₪', 'hash'];
export async function mirrorRows(env, appendFn) {
  const day = ilDay();
  const since = Number(await env.RATE.get('auditmirror:' + day).catch(() => '0')) || 0;
  const rows = (await query(env, { from: day, to: day, since, limit: 2000 })).sort((a, b) => a.ts - b.ts);
  if (!rows.length) return { appended: 0 };
  const values = rows.map(r => { const e = r.event || {}, g = r.guest || {}; return [r.id, new Date(r.ts).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' }), (KIND_INFO[r.kind] || {}).he || r.kind, r.area, r.action, r.ok === null ? '' : (r.ok ? 'כן' : 'לא'), r.review ? 'כן' : '', r.token, e.event || '', e.occasion || '', e.date || '', e.client || '', e.client_phone || '', r.phone, g.name || '', g.id || '', g.rsvp || '', g.seats || '', r.ip, r.country, r.geo || '', r.ua, r.detail, r.data ? JSON.stringify(r.data).slice(0, 5000) : '', r.cost || 0, r.hash || '']; });
  const ok = await appendFn(MIRROR_TAB, values);
  if (ok) await env.RATE.put('auditmirror:' + day, String(rows[rows.length - 1].ts), { expirationTtl: 3 * 86400 }).catch(() => {});
  return { appended: ok ? rows.length : 0, ok };
}
