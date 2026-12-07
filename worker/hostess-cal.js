/* ============================================================================
   ishur.io · hostess-cal.js · events with hostesses → Richard's Google Calendar
   (07/12/2026, Richard)
   ----------------------------------------------------------------------------
   Calendar "דיילות אישורי הגעה" (CAL_ID below, Asia/Jerusalem). One entry per
   event that bought hostesses, from today on:
     title    "דנה + מאיה · חתונה נעם ונעמה"; 🔴 first while fewer are assigned
              than were bought ("🔴 2 דיילות חסרות · …")
     time     reception − 40 min (hostesses on site) → +3h (no chuppah time is kept)
     location the venue name + address (sheet col 38) and the city (col 37)
     notes    client, phone, event type, guests, bought, assigned + phones,
              the staff screen, the Waze link ONLY when the client saved one
              (navlink:<token>, never a generated link), travel ₪250 outside the centre
   Sources (KV): hostessbook:<token> (setup form) · hostess:<token> (bought) ·
   hostassign:<tok8> (phones) · staff:<phone> (name) · navlink:<token>; the sheet
   snapshot row of the event (cancelled col 27, paid col 8, guests tab col 28).
   Writes: the GOOGLE_SA service account with the calendar.events scope.
   Mapping: hcal:<token> = { id, h (content hash), date }. The Google event id
   is fixed per token ('hcal' + token hex), so an insert can never duplicate.
   Off switch: auto:off:hostess_calendar. Failures → Slack only.
   §1 pure (test/hostess-cal.test.mjs) · §2 I/O
   ============================================================================ */
import { parseSa, signedJwt } from './gsheets.js';

export const CAL_ID = 'd0213d3e1bf34335d2f2e0921a025b7fc092ccb3f077c2ddf509c3ad805d7883@group.calendar.google.com';
export const CAL_TZ = 'Asia/Jerusalem';
export const STAFF_SCREEN = 'https://ishur.io/next/calendar.html';
const SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const TOKEN_KEY = 'gsa:caltoken';   /* its own cache: gsa:token holds the sheets read-only token */
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/* ── §1 pure ─────────────────────────────────────────────────────────────── */
const s = v => String(v ?? '').trim();
const nHostess = n => (n === 1 ? 'דיילת' : n + ' דיילות');
export const localPhone = p => { const d = s(p).replace(/\D/g, ''); return d.startsWith('972') ? '0' + d.slice(3) : d; };

/* "חתונה נעם ונעמה": the occasion, then the event name (unless it already starts with it) */
export function eventLabel(ev) {
  const occ = s(ev.occasion), name = s(ev.name);
  if (!name) return occ || 'אירוע';
  return occ && !name.startsWith(occ) ? occ + ' ' + name : name;
}

/* names = assigned hostess names (in order); n = how many were bought */
export function calTitle(ev) {
  const names = (ev.names || []).map(s).filter(Boolean), n = Math.max(Number(ev.n) || 1, 1), label = eventLabel(ev);
  const miss = n - names.length;
  if (miss <= 0) return names.join(' + ') + ' · ' + label;
  const missTxt = miss === 1 ? 'דיילת חסרה' : miss + ' דיילות חסרות';
  return '🔴 ' + (names.length ? names.join(' + ') + ' · ' : '') + missTxt + ' · ' + label;
}

/* local wall-clock times; Google applies CAL_TZ, so no offset math here. reception "HH:MM" (else 19:00), chuppah optional */
export function calTimes(date, reception, chuppah) {
  if (!DATE_RE.test(s(date))) return null;
  const hm = v => { const m = /^(\d{1,2}):(\d{2})$/.exec(s(v)); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  const rec = hm(reception) ?? 19 * 60;
  const startMin = rec - 40;
  let endMin = hm(chuppah);
  if (endMin == null) endMin = startMin + 180;
  else if (endMin <= startMin) endMin += 1440;   /* a chuppah after midnight */
  const at = min => {
    const d = new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) + min * 60000);
    return d.toISOString().slice(0, 16) + ':00';
  };
  return { start: at(startMin), end: at(endMin) };
}

export function calLocation(ev) {
  const venue = s(ev.venue), city = s(ev.city);
  return [venue, city && !venue.includes(city) ? city : ''].filter(Boolean).join(', ');
}

/* ev: { client, buyer, phone, occasion, guests, n, assigned:[{name, phone}], waze, center, board } */
export function calDescription(ev) {
  const n = Math.max(Number(ev.n) || 1, 1), asg = ev.assigned || [];
  const hosts = s(ev.name), buyer = s(ev.buyer);
  const lines = [
    hosts ? 'מארחים: ' + hosts : '',
    buyer && buyer !== hosts ? 'לקוח: ' + buyer : '',
    ev.phone ? 'טלפון לקוח: ' + localPhone(ev.phone) : '',
    s(ev.occasion) ? 'סוג אירוע: ' + s(ev.occasion) : '',
    Number(ev.guests) > 0 ? 'מוזמנים: ' + Number(ev.guests) : '',
    s(ev.reception) ? `קבלת פנים: ${s(ev.reception)} · הגעת דיילות 40 דק׳ לפני` : '',
    'דיילות שנקנו: ' + n,
    asg.length ? 'משובצות:\n' + asg.map(a => '• ' + s(a.name) + (a.phone ? ' ' + localPhone(a.phone) : '')).join('\n') : 'משובצות: עוד אין',
    asg.length < n ? `🔴 חסרות ${n - asg.length} מתוך ${n}` : '',
    s(ev.waze) ? 'ניווט (Waze): ' + s(ev.waze) : '',
    ev.center === false ? 'נסיעות: מחוץ למרכז, ₪250 לכל דיילת' : ev.center === true ? 'נסיעות: מרכז, כלולות' : '',
    'מסך דיילות: ' + (s(ev.board) || STAFF_SCREEN),
  ];
  return lines.filter(Boolean).join('\n');
}

/* Google ids: base32hex (a–v, 0–9), 5–1024 chars. Fixed per event token. */
export const calEventId = token => 'hcal' + s(token).toLowerCase().replace(/[^0-9a-f]/g, '');

export function calBody(ev) {
  const t = calTimes(ev.date, ev.reception, ev.chuppah); if (!t) return null;
  return {
    id: calEventId(ev.token), summary: calTitle({ ...ev, names: (ev.assigned || []).map(a => a.name) }),
    location: calLocation(ev), description: calDescription(ev),
    start: { dateTime: t.start, timeZone: CAL_TZ }, end: { dateTime: t.end, timeZone: CAL_TZ }, status: 'confirmed',
  };
}
/* a short stable hash of what we would write: unchanged → no Google call */
export function bodyHash(b) {
  const str = JSON.stringify([b.summary, b.location, b.description, b.start.dateTime, b.end.dateTime]);
  let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

/* the wanted set. books/bought/asg/staff/nav: kvPrefix maps; rows: sheet event rows; guestsBy: token → count. today: IL day. */
export function desiredEvents({ books = {}, bought = {}, asg = {}, staff = {}, nav = {}, rows = [], guestsBy = {}, today, navOk = () => true }) {
  const pj = v => { if (v && typeof v === 'object') return v; try { return JSON.parse(v); } catch { return null; } };
  const byTok8 = {}; for (const r of rows) { const t = s((r || [])[1]); if (/^[0-9a-f-]{36}$/.test(t)) byTok8[t.slice(0, 8)] = r; }
  const out = [], seen = new Set();
  for (const token of new Set([...Object.keys(books), ...Object.keys(bought)])) {
    const tok8 = token.slice(0, 8); if (seen.has(tok8)) continue;
    const b = pj(books[token]) || {}, p = pj(bought[token]) || {};
    const n = Number(b.n) || Number(p.n) || 0; if (n <= 0) continue;
    const r = byTok8[tok8], c = i => s(r && r[i]);
    if (r && (c(27) === 'כן' || !(Number(c(8)) > 0))) continue;   /* cancelled, or never paid */
    const date = (c(6).slice(0, 10) || s(b.date) || s(p.date)).slice(0, 10);
    if (!DATE_RE.test(date) || (today && date < today)) continue;
    const fullTok = r ? c(1) : token;
    seen.add(tok8);
    const phones = (pj(asg[tok8]) || []).filter(ph => /^9725\d{8}$/.test(String(ph)));
    const assigned = phones.map(ph => ({ phone: ph, name: s((pj(staff[ph]) || {}).name) })).filter(a => a.name);
    const navRaw = s(nav[fullTok] || nav[token]);
    out.push({
      token: fullTok, tok8, date, n, assigned,
      name: c(34) || s(b.client) || c(2), buyer: c(2), phone: c(3) || s(b.phone), occasion: c(5),
      reception: s(b.reception) || c(36), venue: c(38) || s(b.venue), city: c(37) || s(b.city) || s(p.city),
      guests: Number(guestsBy[fullTok]) || 0, waze: navRaw && navOk(navRaw) ? navRaw : '',
      center: typeof b.center === 'boolean' ? b.center : undefined,
    });
  }
  return out;
}

/* ── §2 I/O ─────────────────────────────────────────────────────────────── */
let MEMO = null;
async function calToken(env, fetcher) {
  const now = Date.now();
  if (MEMO && MEMO.exp - now > 120e3) return MEMO.token;
  try { const hit = JSON.parse((await env.RATE.get(TOKEN_KEY)) || 'null'); if (hit && hit.exp - now > 120e3) return (MEMO = hit).token; } catch {}
  const sa = parseSa(env); if (!sa) return null;
  const r = await fetcher('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + (await signedJwt(sa, undefined, SCOPE)) }).catch(() => null);
  const j = r && r.ok ? await r.json().catch(() => null) : null;
  if (!j || !j.access_token) return null;
  MEMO = { token: j.access_token, exp: now + (Number(j.expires_in) || 3600) * 1000 };
  await env.RATE.put(TOKEN_KEY, JSON.stringify(MEMO), { expirationTtl: 3300 }).catch(() => {});
  return MEMO.token;
}
const evUrl = id => `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(CAL_ID)}/events` + (id ? '/' + encodeURIComponent(id) : '') + '?sendUpdates=none';

/* insert, or (the id already exists, also when it was deleted before) replace it */
async function upsert(token, body, fetcher) {
  const h = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  let r = await fetcher(evUrl(''), { method: 'POST', headers: h, body: JSON.stringify(body) });
  if (r.status === 409) r = await fetcher(evUrl(body.id), { method: 'PUT', headers: h, body: JSON.stringify(body) });
  return r;
}

/* deps: { kvPrefix, readSnapshot, navOk, slack, fetcher, now, dry } → { ok, created, updated, deleted, same, errors, events } */
export async function hostessCalReconcile(env, deps) {
  const out = { ok: true, created: 0, updated: 0, deleted: 0, same: 0, errors: [], events: [] };
  const fetcher = deps.fetcher || fetch, now = deps.now || Date.now();
  if (!env.RATE) return { ...out, ok: false, why: 'no-kv' };
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: CAL_TZ }).format(new Date(now));
  /* every listing must answer: an empty map from a failed read would look like "delete everything" */
  const strict = async p => { const page = await env.RATE.list({ prefix: p, limit: 1 }); if (!page) throw new Error('kv-list ' + p); return deps.kvPrefix(env, p); };
  let books, bought, asg, staff, nav, mapped, snap;
  try {
    [books, bought, asg, staff, nav, mapped] = await Promise.all(['hostessbook:', 'hostess:', 'hostassign:', 'staff:', 'navlink:', 'hcal:'].map(strict));
    snap = await deps.readSnapshot(env);
  } catch (e) { return { ...out, ok: false, why: 'read: ' + String((e && e.message) || e) }; }
  const rows = (snap && snap.events && snap.events.values) || null;
  if (!rows || !rows.length) return { ...out, ok: false, why: 'no-snapshot' };
  const guestsBy = {}; for (const g of (snap.guests && snap.guests.values) || []) { const t = s((g || [])[28]); if (t) guestsBy[t] = (guestsBy[t] || 0) + 1; }
  /* KV list() lags its own writes: the keys a trigger just wrote are read directly */
  for (const t of deps.fresh || []) {
    const t8 = String(t).slice(0, 8);
    const [bk, bo, as] = await Promise.all(['hostessbook:' + t, 'hostess:' + t, 'hostassign:' + t8].map(k => env.RATE.get(k).catch(() => null)));
    if (bk) books[t] = bk; else delete books[t];
    if (bo) bought[t] = bo; else delete bought[t];
    if (as) asg[t8] = as; else delete asg[t8];
  }
  const want = desiredEvents({ books, bought, asg, staff, nav, rows, guestsBy, today, navOk: deps.navOk || (() => true) });
  const token = deps.dry ? null : await calToken(env, fetcher);
  if (!deps.dry && !token) return { ...out, ok: false, why: 'no-google-token' };
  const keep = new Set();
  for (const ev of want) {
    const body = calBody(ev); if (!body) continue;
    keep.add(ev.token);
    const h = bodyHash(body), prev = (() => { try { return JSON.parse(mapped[ev.token] || 'null'); } catch { return null; } })();
    out.events.push({ date: ev.date, title: body.summary, tok8: ev.tok8 });
    if (prev && prev.h === h) { out.same++; continue; }
    if (deps.dry) { prev ? out.updated++ : out.created++; continue; }
    const r = await upsert(token, body, fetcher).catch(e => ({ ok: false, status: 0, e }));
    if (!r.ok) { out.errors.push(ev.tok8 + ':' + r.status); continue; }
    prev ? out.updated++ : out.created++;
    await env.RATE.put('hcal:' + ev.token, JSON.stringify({ id: body.id, h, date: ev.date }), { expirationTtl: 400 * 86400 });
  }
  /* mapped but no longer wanted (cancelled, hostesses removed): delete — only future entries; a past one stays as history */
  for (const [tok, v] of Object.entries(mapped)) {
    if (keep.has(tok)) continue;
    let m = null; try { m = JSON.parse(v); } catch {}
    if (!m || !m.id) continue;
    if (m.date && m.date < today) { if (!deps.dry) await env.RATE.delete('hcal:' + tok).catch(() => {}); continue; }
    if (deps.dry) { out.deleted++; continue; }
    const r = await fetcher(evUrl(m.id), { method: 'DELETE', headers: { Authorization: 'Bearer ' + token } }).catch(() => ({ ok: false, status: 0 }));
    if (r.ok || r.status === 404 || r.status === 410) { out.deleted++; await env.RATE.delete('hcal:' + tok).catch(() => {}); }
    else out.errors.push(tok.slice(0, 8) + ':del:' + r.status);
  }
  if (out.errors.length) {
    out.ok = false;
    if (deps.slack) await deps.slack(`📅 *יומן דיילות: הסנכרון נכשל ל-${out.errors.length} אירועים*\n\n• ${out.errors.slice(0, 10).join('\n• ')}\n\nמה לעשות: לבדוק שהיומן משותף עם חשבון השירות ושה-Calendar API פעיל`, { key: 'hostess_cal_fail', important: true }).catch(() => {});
  }
  return out;
}
