/* ============================================================================
   ishur.io · venue.js · the hall's side of an event (Richard 29/12/2026)
   ----------------------------------------------------------------------------
   "שנוכל להתממשק עם אולמות כמו המתחרים". A hall's system (iPlan and the like) has no API. What moves between
   us and a hall is a FILE and a LINK, never a script inside the hall's own system:
     1. file in    · the hall's table list (number/name + seats) and the hall's seating (name/phone + table)
                     → read here, shown as a preview, applied by the seating page itself (so its undo and save cover it)
     2. link out   · hall.html?h=<id>: a read-only page for the hall's manager. No login; the id is 128 random bits,
                     it is NOT the board token and not the id on the QR poster. Off switch per event.
     3. the door   · door.html?s=<hostess sid>: our hostess marks who arrived. Works through a bad connection
                     (the page queues, counts are absolute so a repeat is harmless), two phones see each other.
   KV: hall:<id>            = { tok, on, phones, at }        hallof:<token> = <id>
       doorx:<token>:<xid>  = '1' + metadata { n, c, t, by, at }   somebody who came and is not on the list
       doorxnew:<token>     = { <xid>: { n, c, t, by, at, del } }  the last minutes (list() lags its own writes)
   The arrival marks are the board's own: arrived:<token>:<guest id> (+ arrnew:<token>, arrivals.js).
   ========================================================================== */
import { normPhone, isWaPhone, HDR_NAME, HDR_FIRST, HDR_LAST, tableName } from './parse.js';
export { tableName };
import { arrivedView, arrivedRecentOf, arrivedRecentPut } from './arrivals.js';

const S = v => String(v ?? '').replace(/[\u200e\u200f]/g, '').trim();
const HDR_TABLE = /(שולחן|table|tbl)/i;
const HDR_SEATS = /(מקומות|כסאות|כיסאות|קיבולת|כמות|סועדים|מספר אנשים|seats|capacity|chairs|pax|size)/i;
export const MAX_TABLES = 80;

/* the same person written two ways: spaces, quotes, upper/lower case */
export const nameKey = v => S(v).replace(/["'׳״`.,]/g, '').replace(/\s+/g, ' ').toLowerCase();

/* ── 1. a file from the hall ─────────────────────────────────────────────────
   rows (array of arrays, as parse.js reads any CSV / XLSX) →
     { kind: 'tables', tables: [{ name, cap|null }], more }          a table list
     { kind: 'assign', rows: [{ name, phone, table }], no_table }    who sits where
     { kind: 'unknown' }                                             no table column was found
   Columns are found by their header, in any order; a table list with no header at all is read as "name, seats". */
export function readHallFile(rows) {
  if (!Array.isArray(rows) || !rows.length) return { kind: 'unknown' };
  const cell = (r, c) => S((r || [])[c]);
  const width = Math.min(30, Math.max(0, ...rows.slice(0, 400).map(r => (r || []).length)));
  let h = -1;
  for (let i = 0; i < Math.min(8, rows.length) && h < 0; i++) {
    const r = rows[i] || [];
    for (let c = 0; c < width; c++) { const v = cell(r, c); if (v && v.length <= 24 && HDR_TABLE.test(v) && !/\d{3,}/.test(v)) { h = i; break; } }
  }
  if (h >= 0) {
    const head = []; for (let c = 0; c < width; c++) head.push(cell(rows[h], c));
    const body = rows.slice(h + 1);
    let seatsC = -1; for (let c = 0; c < width; c++) if (head[c] && HDR_SEATS.test(head[c])) { seatsC = c; break; }
    let tableC = -1; for (let c = 0; c < width; c++) if (c !== seatsC && head[c] && HDR_TABLE.test(head[c])) { tableC = c; break; }
    if (tableC < 0 && seatsC >= 0 && HDR_TABLE.test(head[seatsC])) { tableC = seatsC; seatsC = -1; }   /* "מקומות בשולחן" alone is not a table column */
    let nameC = -1; for (let c = 0; c < width; c++) if (c !== tableC && head[c] && HDR_NAME.test(head[c])) { nameC = c; break; }
    const find = re => { for (let c = 0; c < width; c++) if (c !== tableC && c !== nameC && head[c] && re.test(head[c]) && !HDR_TABLE.test(head[c])) return c; return -1; };
    const first = nameC < 0 ? find(HDR_FIRST) : -1, last = nameC < 0 ? find(HDR_LAST) : -1;
    let phoneC = -1, best = 0;
    for (let c = 0; c < width; c++) { if (c === tableC) continue; let n = 0, ok = 0; for (const r of body.slice(0, 400)) { const v = cell(r, c); if (!v) continue; n++; if (isWaPhone(normPhone(v))) ok++; } if (ok >= 1 && ok / n >= 0.5 && ok > best) { best = ok; phoneC = c; } }
    if (tableC >= 0 && (nameC >= 0 || (first >= 0 && last >= 0) || first >= 0 || phoneC >= 0)) {
      const out = []; let noTable = 0;
      for (const r of body) {
        const name = nameC >= 0 ? cell(r, nameC) : [first >= 0 ? cell(r, first) : '', last >= 0 ? cell(r, last) : ''].filter(Boolean).join(' ');
        const p = phoneC >= 0 ? normPhone(cell(r, phoneC)) : '', table = tableName(cell(r, tableC));
        if (!name && !p) continue;
        if (!table) { noTable++; continue; }
        out.push({ name: name.slice(0, 60), phone: isWaPhone(p) ? p : '', table });
        if (out.length >= 3000) break;
      }
      return { kind: 'assign', rows: out, no_table: noTable };
    }
    if (tableC >= 0) return tablesOf(body.map(r => [cell(r, tableC), seatsC >= 0 ? cell(r, seatsC) : '']));
    return { kind: 'unknown' };
  }
  /* no header: a phone anywhere means a guest list, and without a header its table column can not be told from the count */
  for (const r of rows.slice(0, 200)) for (let c = 0; c < width; c++) if (isWaPhone(normPhone(cell(r, c))) && /\d{9}/.test(cell(r, c).replace(/\D/g, ''))) return { kind: 'unknown' };
  let a = -1, b = -1;
  for (let c = 0; c < width && a < 0; c++) if (rows.some(r => cell(r, c))) a = c;
  if (a < 0) return { kind: 'unknown' };
  for (let c = a + 1; c < width && b < 0; c++) if (rows.some(r => cell(r, c))) b = c;
  if (rows.some(r => cell(r, a).length > 24)) return { kind: 'unknown' };
  return tablesOf(rows.map(r => [cell(r, a), b >= 0 ? cell(r, b) : '']));
}
function tablesOf(pairs) {
  const seen = new Map();
  for (const [n0, c0] of pairs) {
    const name = tableName(n0); if (!name) continue;
    const c = parseInt(String(c0).replace(/\.0+$/, ''), 10);
    seen.set(name, { name, cap: Number.isFinite(c) && c >= 1 ? Math.min(60, c) : (seen.get(name) || {}).cap ?? null });
  }
  const all = [...seen.values()];
  if (!all.length) return { kind: 'unknown' };
  return { kind: 'tables', tables: all.slice(0, MAX_TABLES), more: Math.max(0, all.length - MAX_TABLES) };
}

/* guests: [{ id, name, phone }] of ONE event · rows: readHallFile(...).rows
   A row finds its guest by the phone first; a phone that several guests share is settled by the name. With no phone
   match the name must be the same and must belong to one guest only: a name two guests carry is never guessed.
   → { updates: [{ id, name, table, by }], not_found: [{ name, last4, table, why }], repeats } */
export function matchAssignments(guests, rows) {
  const byPhone = new Map(), byName = new Map();
  for (const g of guests || []) {
    const p = normPhone(g.phone || ''), k = nameKey(g.name);
    if (p) byPhone.set(p, [...(byPhone.get(p) || []), g]);
    if (k) byName.set(k, [...(byName.get(k) || []), g]);
  }
  const updates = [], notFound = [], taken = new Set(); let repeats = 0;
  for (const r of rows || []) {
    const k = nameKey(r.name); let hit = null, by = '', why = 'none';
    const ph = r.phone ? byPhone.get(r.phone) || [] : [];
    if (ph.length === 1) { hit = ph[0]; by = 'phone'; }
    else if (ph.length > 1) { const same = ph.filter(g => nameKey(g.name) === k); if (same.length === 1) { hit = same[0]; by = 'phone'; } else why = 'several'; }
    if (!hit && !ph.length && k) { const nm = byName.get(k) || []; if (nm.length === 1) { hit = nm[0]; by = 'name'; } else if (nm.length > 1) why = 'several'; }
    if (!hit) { notFound.push({ name: S(r.name).slice(0, 60), last4: String(r.phone || '').slice(-4), table: r.table, why }); continue; }
    if (taken.has(hit.id)) { repeats++; continue; }
    taken.add(hit.id); updates.push({ id: hit.id, name: S(hit.name).slice(0, 60), table: r.table, by });
  }
  return { updates, not_found: notFound, repeats };
}

/* POST multipart { token, file } → the preview. Reads only; the seating page applies it and saves through its own routes. */
export async function handleHallImport(request, env, origin, d) {
  let form; try { form = await request.formData(); } catch { return d.deny(400, 'bad-form', origin); }
  const tok = S(form.get('token'));
  if (!/^[0-9a-f-]{36}$/.test(tok) || !(await d.tokenRecord(env, tok))) return d.deny(404, 'unknown-token', origin);
  if (await d.overBudget(env, 'rl:hallimport:' + tok, 40, 3600)) return d.deny(429, 'slow-down', origin);
  const file = form.get('file');
  if (!file || typeof file !== 'object' || !file.arrayBuffer) return d.okJson({ ok: false, error: 'no-file' }, origin);
  if (file.size > 4 * 1024 * 1024 || !/\.(csv|xlsx|xls)$/i.test(file.name || '')) return d.okJson({ ok: false, error: 'bad-file' }, origin);
  let rows; try { rows = d.parseGuestFile(file.name, await file.arrayBuffer()); } catch { return d.okJson({ ok: false, error: 'unreadable' }, origin); }
  const read = readHallFile(rows);
  if (read.kind === 'tables') return d.okJson({ ok: true, kind: 'tables', tables: read.tables, more: read.more }, origin);
  if (read.kind !== 'assign') return d.okJson({ ok: false, error: 'no-table-column' }, origin);
  const raw = await d.readSnapshot(env).catch(() => null);
  if (!raw || !raw.guests || !Array.isArray(raw.guests.values)) return d.okJson({ ok: false, error: 'try-again' }, origin);
  const guests = raw.guests.values.filter(g => S((g || [])[28]) === tok && S(g[2])).map(g => ({ id: S(g[2]), name: S(g[3]), phone: S(g[4]) }));
  const m = matchAssignments(guests, read.rows);
  return d.okJson({ ok: true, kind: 'assign', updates: m.updates.slice(0, 3000), not_found: m.not_found.slice(0, 300), not_found_n: m.not_found.length, repeats: m.repeats, no_table: read.no_table }, origin);
}

/* ── 1b. a table column in the client's own guest file (parse.js arrangeGuestColumns) ──
   The rows are appended in the sheet's own 29 columns as always; the table is written after them by the seating write
   (d.seat), which needs the new rows on the sheet. What could not be written yet waits in filetables:<token> and the
   seating screen applies it the next time it opens (the seat plan read hands it over). Nothing is ever dropped silently. */
export async function saveFileTables(env, token, pairs, d) {
  const list = (pairs || []).filter(p => p && p.id && p.table).slice(0, 3000);
  if (!list.length || !env.RATE) return { saved: 0, waiting: 0 };
  await env.RATE.put('filetables:' + token, JSON.stringify(list), { expirationTtl: 60 * 86400 }).catch(() => {});
  let saved = 0;
  for (let i = 0; i < list.length; i += 400) {
    const part = list.slice(i, i + 400); let ok = false;
    for (let k = 0; k < 2 && !ok; k++) {
      ok = (await d.seat(token, part).catch(() => 0)) === part.length;
      if (!ok && k === 0) await new Promise(r => setTimeout(r, d.waitMs ?? 1500));
    }
    if (!ok) break;
    saved += part.length;
  }
  if (saved === list.length) await env.RATE.delete('filetables:' + token).catch(() => {});
  return { saved, waiting: list.length - saved };
}
export async function fileTablesWaiting(env, token) { const v = await kvJson(env, 'filetables:' + token); return Array.isArray(v) ? v.slice(0, 3000) : []; }

/* ── 2. the hall's link ──────────────────────────────────────────────────── */
export const HALL_ID_RE = /^[0-9a-f]{32}$/;
const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
const kvJson = async (env, k) => { try { return JSON.parse(await env.RATE.get(k) || 'null'); } catch { return null; } };
const phoneShown = p => { const d = normPhone(p || ''); return /^9725\d{8}$/.test(d) ? '0' + d.slice(3, 5) + '-' + d.slice(5) : d ? '+' + d : ''; };
const tnum = t => { const m = /\d+/.exec(String(t ?? '')); return m ? Number(m[0]) : Infinity; };
const byTable = (a, b) => (tnum(a) - tnum(b)) || String(a).localeCompare(String(b), 'he');

/* the link's state for the board; body.action: create | on | off | phones (body.phones) | new (a fresh address, the old one stops) */
export async function hallLinkApi(env, tok, body = {}) {
  let id = await env.RATE.get('hallof:' + tok), rec = id && HALL_ID_RE.test(id) ? await kvJson(env, 'hall:' + id) : null;
  if (rec && rec.tok !== tok) { rec = null; id = ''; }
  const act = String(body.action || 'get'); let changed = false;
  const save = async () => { await env.RATE.put('hall:' + id, JSON.stringify(rec)); await env.RATE.put('hallof:' + tok, id); changed = true; };
  if (act === 'create' || act === 'on') {
    if (!rec) { id = hex(16); rec = { tok, on: true, phones: false, at: new Date().toISOString() }; await save(); }
    else if (!rec.on) { rec.on = true; await save(); }
  } else if (act === 'off' && rec && rec.on) { rec.on = false; await save(); }
  else if (act === 'phones' && rec && typeof body.phones === 'boolean' && rec.phones !== body.phones) { rec.phones = body.phones; await save(); }
  else if (act === 'new' && rec) { await env.RATE.delete('hall:' + id).catch(() => {}); id = hex(16); rec = { ...rec, on: true, at: new Date().toISOString() }; await save(); }
  return { ok: true, exists: !!rec, on: !!(rec && rec.on), phones: !!(rec && rec.phones), id: rec && rec.on ? id : '', changed };
}

/* POST { token, action?, phones? } · the board (client or staff, by the board token). The answer carries the link's id only while it is on. */
export async function handleHallLink(request, env, origin, d) {
  if (!env.RATE) return d.deny(503, 'kv-not-bound', origin);
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  const tok = S(b.token);
  if (!/^[0-9a-f-]{36}$/.test(tok) || !(await d.tokenRecord(env, tok))) return d.deny(404, 'unknown-token', origin);
  if (await d.overBudget(env, 'rl:halllink:' + tok, 120, 3600)) return d.deny(429, 'slow-down', origin);
  const out = await hallLinkApi(env, tok, b);
  if (out.changed && d.logEvent) await d.logEvent(env, { area: 'לוח לקוח', action: 'קישור לאולם: ' + ({ create: 'נוצר', on: 'הופעל', off: 'כובה', phones: b.phones ? 'טלפונים מוצגים' : 'טלפונים מוסתרים', new: 'כתובת חדשה, הישנה הפסיקה לעבוד' }[S(b.action)] || S(b.action)), ok: true, token: tok }).catch(() => {});
  return d.okJson(out, origin);
}

/* what the hall's manager sees: confirmed guests (and anybody who arrived), by table. No guest ids, no token, phones only when the event's switch is on. */
export function buildHallView(raw, tok, { phones = false, arrived = {}, plan = null, extras = [] } = {}) {
  const ev = ((raw && raw.events && raw.events.values) || []).find(r => S((r || [])[1]) === tok);
  if (!ev || S(ev[27]) === 'כן') return null;
  const c = i => S(ev[i]);
  const caps = {}; for (const t of (plan && plan.tables) || []) if (t && t.name) caps[S(t.name)] = Number(t.cap) || 0;
  const splits = (plan && plan.splits) || {};
  const tables = new Map(), put = (tn, g) => { if (!tables.has(tn)) tables.set(tn, { name: tn, cap: caps[tn] || 0, seats: 0, arrived: 0, guests: [] }); const t = tables.get(tn); t.guests.push(g); t.seats += g.seats; t.arrived += g.arrived; };
  /* 29/12 Richard: one meaning for "הגיעו" everywhere: listed guests who arrived. Somebody who is not on the list is counted beside it (walkins), never inside it. */
  const tot = { invitations: 0, seats: 0, arrived: 0, arrived_invitations: 0, walkins: (extras || []).reduce((a, x) => a + (Number(x && x.n) || 0), 0) };
  for (const g of ((raw.guests && raw.guests.values) || [])) {
    if (S((g || [])[28]) !== tok || !S(g[2])) continue;
    const id = S(g[2]), arr = Number(arrived[id]) || 0, coming = S(g[15]) === 'מגיע';
    if (!coming && !arr) continue;
    const seats = coming ? (Number(S(g[13])) || Number(S(g[5])) || 1) : arr;
    const base = { name: S(g[3]) || 'אורח', ...(phones ? { phone: phoneShown(g[4]) } : {}) };
    tot.invitations++; tot.seats += seats; tot.arrived += arr; if (arr) tot.arrived_invitations++;
    const cellT = S(g[30]), sp = splits[id];
    /* one party at two tables: the kept counts (seatplan-splits.js) when they still match the cell, else the first table */
    const parts = sp && Array.isArray(sp.parts) && [sp.main, ...sp.parts.map(x => x && x.t)].map(S).filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(', ') === cellT
      ? [{ t: S(sp.main), n: Math.max(0, seats - sp.parts.reduce((a, x) => a + (Math.floor(Number(x.n)) || 0), 0)) }, ...sp.parts.map(x => ({ t: S(x.t), n: Math.floor(Number(x.n)) || 0 }))].filter(x => x.n > 0)
      : [{ t: cellT.includes(', ') && !caps[cellT] ? cellT.split(', ')[0] : cellT, n: seats }];
    let left = arr;
    parts.forEach((p, i) => { const a = i === parts.length - 1 ? left : Math.min(left, p.n); left -= a; put(p.t, { ...base, seats: p.n, arrived: a, ...(parts.length > 1 ? { part: true } : {}) }); });
  }
  for (const n of Object.keys(caps)) if (!tables.has(n)) tables.set(n, { name: n, cap: caps[n], seats: 0, arrived: 0, guests: [] });
  const list = [...tables.values()].filter(t => t.name).sort((a, b) => byTable(a.name, b.name));
  for (const t of list) t.guests.sort((a, b) => a.name.localeCompare(b.name, 'he'));
  const none = tables.get('');
  return {
    ok: true, phones: !!phones,
    event: { name: c(34) || c(2), occasion: c(5), date: c(6).slice(0, 10), time: c(36), venue: c(4), city: c(37) },
    totals: tot, tables: list, no_table: none ? none.guests.sort((a, b) => a.name.localeCompare(b.name, 'he')) : [],
    at: new Date().toISOString(),
  };
}

/* POST { h } · public, read-only. A link that is off, unknown, or of a cancelled event answers the same 404. */
export async function handleHallView(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  const id = S(b.h).toLowerCase();
  if (!HALL_ID_RE.test(id)) return d.deny(404, 'not-found', origin);
  const ip = request.headers.get('CF-Connecting-IP') || 'x';
  if (await d.overBudget(env, 'rl:hallview:' + ip, 600, 3600)) return d.deny(429, 'slow-down', origin);
  const rec = await kvJson(env, 'hall:' + id);
  if (!rec || !rec.on || !/^[0-9a-f-]{36}$/.test(String(rec.tok || ''))) return d.deny(404, 'not-found', origin);
  const tok = rec.tok;
  const raw = await d.readSnapshot(env).catch(() => null);
  if (!raw) return d.deny(503, 'try-again', origin);
  const av = arrivedView(await d.kvPrefixPar(env, `arrived:${tok}:`), await arrivedRecentOf(env, tok));
  const view = buildHallView(raw, tok, { phones: !!rec.phones, arrived: av.byId, plan: await kvJson(env, 'seatplan:' + tok), extras: await doorExtras(env, tok) });
  if (!view) return d.deny(404, 'not-found', origin);
  return d.okJson(view, origin);
}

/* ── 3. the door ─────────────────────────────────────────────────────────── */
const SID_RE = /^[0-9a-f]{24}$/;
const XID_RE = /^[a-z0-9]{8,20}$/;
const X_RECENT_MS = 10 * 60 * 1000;
async function sha10(text) { const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)); return [...new Uint8Array(h)].slice(0, 5).map(b => b.toString(16).padStart(2, '0')).join(''); }

/* the events a hostess works today: a hostess booking dated today that she is assigned to (as staffOnMessage decides) */
export async function doorEvents(env, phone, day) {
  const out = [];
  try {
    for (const k of (await env.RATE.list({ prefix: 'hostessbook:', limit: 500 })).keys || []) {
      const b = await kvJson(env, k.name); if (!b || b.date !== day) continue;
      const tok = k.name.slice(12), a = await kvJson(env, 'hostassign:' + tok.slice(0, 8));
      if (Array.isArray(a) && a.includes(phone)) out.push({ tok, name: S(b.name || b.event || b.client || ''), eid: await sha10('door:' + tok) });
    }
  } catch {}
  return out.sort((a, b) => a.eid.localeCompare(b.eid));
}

/* somebody at the door who is not on the list: its own list for the hosts, never a guest row and never a message */
export function extrasView(listed, recent, now = Date.now()) {
  const byId = {};
  for (const [id, m] of Object.entries(listed || {})) if (m) byId[id] = { id, name: S(m.n), n: Number(m.c) || 1, table: S(m.t), by: S(m.by), at: Number(m.at) || 0 };
  for (const [id, m] of Object.entries(recent || {})) {
    if (!m || now - (Number(m.w) || 0) > X_RECENT_MS) continue;
    if (m.del) delete byId[id]; else byId[id] = { id, name: S(m.n), n: Number(m.c) || 1, table: S(m.t), by: S(m.by), at: Number(m.at) || 0 };
  }
  return Object.values(byId).sort((a, b) => a.at - b.at);
}
export async function doorExtras(env, tok) {
  const listed = {}; let cursor;
  for (let i = 0; i < 3; i++) {
    const page = await env.RATE.list({ prefix: `doorx:${tok}:`, cursor, limit: 1000 }).catch(() => null); if (!page) break;
    for (const k of page.keys) listed[k.name.split(':').pop()] = k.metadata || null;
    if (page.list_complete) break; cursor = page.cursor;
  }
  return extrasView(listed, await kvJson(env, 'doorxnew:' + tok));
}
/* what the hosts see on their board: a name, how many, when. Nothing about who wrote it. */
export async function extrasForHosts(env, tok) { return (await doorExtras(env, tok)).slice(0, 300).map(x => ({ name: x.name, n: x.n, at: x.at, ...(x.table ? { table: x.table } : {}) })); }
async function extraRecent(env, tok, id, m) {
  const now = Date.now(), cur = (await kvJson(env, 'doorxnew:' + tok)) || {}, next = {};
  for (const [k, v] of Object.entries(cur)) if (v && now - (Number(v.w) || 0) <= X_RECENT_MS) next[k] = v;
  next[id] = { ...m, w: now };
  await env.RATE.put('doorxnew:' + tok, JSON.stringify(next), { expirationTtl: 3600 }).catch(() => {});
}

/* what the door page gets about a guest: a name, a table, how many, the answer, and the LAST FOUR digits of the phone */
export function doorGuests(raw, tok) {
  const out = [];
  for (const g of ((raw && raw.guests && raw.guests.values) || [])) {
    if (S((g || [])[28]) !== tok || !S(g[2])) continue;
    const rsvp = S(g[15]), ph = normPhone(g[4] || '');
    out.push({ id: S(g[2]), name: S(g[3]) || 'אורח', n: (rsvp === 'מגיע' ? Number(S(g[13])) : 0) || Number(S(g[5])) || 1, table: S(g[30]), st: rsvp === 'מגיע' ? 'yes' : rsvp === 'לא מגיע' ? 'no' : 'wait', p4: ph ? ph.slice(-4) : '' });
  }
  return out;
}

/* POST json { s, ev?, action: load | poll | sync, marks?: [{ id, n }], adds?: [{ id, name, n, table, at }], dels?: [xid] }
   s = the hostess's own link id (staff.html). The event is hers by assignment, today only; the board token never leaves the Worker. */
export async function handleDoor(request, env, origin, d) {
  if (!env.RATE) return d.deny(503, 'kv-not-bound', origin);
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  const sid = S(b.s).toLowerCase(); const phone = SID_RE.test(sid) ? await env.RATE.get('staffsid:' + sid) : '';
  const st = phone ? await kvJson(env, 'staff:' + phone) : null;
  if (!st) return d.deny(403, 'bad-link', origin);
  if (await d.overBudget(env, 'rl:door:' + phone, 8000, 3600)) return d.deny(429, 'slow-down', origin);
  const day = d.ilDate(new Date()), evs = await doorEvents(env, phone, day);
  const who = S(st.name).split(' ')[0];
  if (!evs.length) return d.okJson({ ok: true, none: true, name: who }, origin);
  const ev = evs.length === 1 ? evs[0] : evs.find(e => e.eid === S(b.ev));
  if (!ev) return d.okJson({ ok: true, choose: evs.map(e => ({ ev: e.eid, name: e.name })), name: who }, origin);
  const tok = ev.tok, action = S(b.action) || 'load';
  const done = { marks: [], adds: [], dels: [], refused: [] };
  if (action === 'sync') {
    for (const m of (Array.isArray(b.marks) ? b.marks : []).slice(0, 60)) {
      const gid = S(m && m.id); if (!gid || gid.length > 60) continue;
      if (!(await d.guestKnown(env, tok, gid))) { done.refused.push(gid); continue; }
      const n = Math.max(0, Math.min(99, parseInt(m.n, 10) || 0)), key = `arrived:${tok}:${gid}`;
      if (n > 0) await env.RATE.put(key, String(n), { expirationTtl: 120 * 86400 }); else await env.RATE.delete(key).catch(() => {});
      await arrivedRecentPut(env, tok, gid, n);
      done.marks.push(gid);
    }
    const adds = (Array.isArray(b.adds) ? b.adds : []).slice(0, 20), dels = (Array.isArray(b.dels) ? b.dels : []).slice(0, 20);
    if ((adds.length || dels.length) && await d.overBudget(env, 'rl:doorx:' + tok, 400, 86400)) return d.deny(429, 'slow-down', origin);
    for (const x of adds) {
      const id = S(x && x.id), name = S(x && x.name).replace(/[<>]/g, '').replace(/\s+/g, ' ').slice(0, 60);
      if (!XID_RE.test(id) || name.length < 2) continue;
      const m = { n: name, c: Math.max(1, Math.min(30, parseInt(x.n, 10) || 1)), t: tableName(x.table), by: S(st.name).slice(0, 40), at: Number(x.at) || Date.now() };
      await env.RATE.put(`doorx:${tok}:${id}`, '1', { expirationTtl: 120 * 86400, metadata: m });
      await extraRecent(env, tok, id, m);
      done.adds.push(id);
    }
    for (const id0 of dels) {
      const id = S(id0); if (!XID_RE.test(id)) continue;
      await env.RATE.delete(`doorx:${tok}:${id}`).catch(() => {});
      await extraRecent(env, tok, id, { del: 1 });
      done.dels.push(id);
    }
    if (done.adds.length && d.logEvent) await d.logEvent(env, { area: 'דיילות', action: `בכניסה: ${done.adds.length === 1 ? 'אורח שלא ברשימה נרשם' : done.adds.length + ' אורחים שלא ברשימה נרשמו'} · ${st.name || ''}`, ok: true, token: tok, phone }).catch(() => {});
  }
  const av = arrivedView(await d.kvPrefixPar(env, `arrived:${tok}:`), await arrivedRecentOf(env, tok));
  const out = { ok: true, name: who, ev: ev.eid, event: ev.name, arrived: av.byId, extras: await doorExtras(env, tok), ...(action === 'sync' ? { done } : {}) };
  if (action === 'load') {
    const raw = await d.readSnapshot(env).catch(() => null);
    if (!raw || !raw.guests) return d.okJson({ ...out, ok: false, error: 'try-again' }, origin);
    const plan = await kvJson(env, 'seatplan:' + tok);
    out.guests = doorGuests(raw, tok);
    out.caps = {}; for (const t of (plan && plan.tables) || []) if (t && t.name) out.caps[S(t.name)] = Number(t.cap) || 0;
  }
  return d.okJson(out, origin);
}

/* ── 4. the hall's background (Richard 29/12, seen in a hall's system) ─────────────────────────────────────────────
   The couple chooses what lies under the tables in the hall view: one of a few drawn floors and scenes (garden, pool side,
   beach, a classic hall with a dance floor, an evening hall: all drawn by the page, no photos), or a picture of the
   hall's own sketch (jpg/png, sniffed by its first bytes, 3 MB at most), with how strong it shows and how wide it is.
   Off by default: no key = today's look. KV: hallbg:<token> = { style, op, w, img, at } · hallbgimg:<token> = the picture.
   POST JSON { token }                      → the state
        JSON { token, style?, op?, w? }     → save        JSON { token, remove_image:true } → the picture is deleted
        JSON { token, image:true }          → the picture's bytes (private, by the board token in the body, never in an address)
        multipart token + file              → a new picture; the style becomes 'image' */
export const BG_STYLES = ['', 'plain', 'parquet', 'stone', 'garden', 'pool', 'beach', 'classic', 'evening', 'image'];
export const BG_MAX_BYTES = 3 * 1024 * 1024;
const bgClean = r => { const o = r && typeof r === 'object' ? r : {}; const img = !!o.img; let style = BG_STYLES.includes(o.style) ? o.style : ''; if (style === 'image' && !img) style = '';
  return { style, op: Math.max(.1, Math.min(1, Number(o.op) || .6)), w: Math.max(400, Math.min(3600, Math.round(Number(o.w)) || 1400)), img }; };
export async function handleHallBg(request, env, origin, d) {
  if (!env.RATE) return d.deny(503, 'kv-not-bound', origin);
  const multi = /multipart\/form-data/i.test(request.headers.get('Content-Type') || '');
  let b = {}, file = null;
  if (multi) { let fd; try { fd = await request.formData(); } catch { return d.deny(400, 'bad-form', origin); } b = { token: fd.get('token') }; file = fd.get('file'); if (!file || typeof file === 'string') return d.deny(400, 'no-file', origin); }
  else { try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); } }
  const tok = S(b.token);
  if (!/^[0-9a-f-]{36}$/.test(tok) || !(await d.tokenRecord(env, tok))) return d.deny(404, 'unknown-token', origin);
  const cur = bgClean(await kvJson(env, 'hallbg:' + tok));
  const put = async next => { const v = bgClean(next); await env.RATE.put('hallbg:' + tok, JSON.stringify({ ...v, at: new Date().toISOString() })); return d.okJson({ ok: true, ...v }, origin); };
  if (file) {
    if (await d.overBudget(env, 'rl:hallbgup:' + tok, 20, 3600)) return d.deny(429, 'slow-down', origin);
    if (file.size > BG_MAX_BYTES) return d.deny(413, 'too-big', origin);
    const buf = await file.arrayBuffer();
    if (buf.byteLength > BG_MAX_BYTES) return d.deny(413, 'too-big', origin);
    const mime = d.sniffImage(new Uint8Array(buf.slice(0, 16)));
    if (!mime) return d.deny(415, 'not-an-image', origin);
    await env.RATE.put('hallbgimg:' + tok, buf, { metadata: { mime } });
    if (d.logEvent) await d.logEvent(env, { area: 'לוח לקוח', action: 'סידור הושבה: הועלה שרטוט האולם כרקע', ok: true, token: tok }).catch(() => {});
    return put({ ...cur, style: 'image', img: true });
  }
  if (b.image === true) {
    const hit = cur.img ? await env.RATE.getWithMetadata('hallbgimg:' + tok, 'arrayBuffer').catch(() => null) : null;
    if (!hit || !hit.value) return d.deny(404, 'no-image', origin);
    const mime = d.sniffImage(new Uint8Array(hit.value.slice(0, 16)));
    if (!mime) return d.deny(404, 'no-image', origin);
    const h = new Headers(d.okJson({}, origin).headers); h.set('Content-Type', mime); h.set('Cache-Control', 'private, no-store'); h.set('X-Content-Type-Options', 'nosniff'); h.set('Content-Security-Policy', "default-src 'none'; sandbox");
    return new Response(hit.value, { headers: h });
  }
  if (b.remove_image === true) {
    if (await d.overBudget(env, 'rl:hallbg:' + tok, 600, 3600)) return d.deny(429, 'slow-down', origin);
    await env.RATE.delete('hallbgimg:' + tok).catch(() => {});
    return put({ ...cur, img: false, style: cur.style === 'image' ? '' : cur.style });
  }
  if (b.style !== undefined || b.op !== undefined || b.w !== undefined) {
    if (await d.overBudget(env, 'rl:hallbg:' + tok, 600, 3600)) return d.deny(429, 'slow-down', origin);
    if (b.style !== undefined && !BG_STYLES.includes(b.style)) return d.deny(400, 'bad-style', origin);
    return put({ ...cur, ...(b.style !== undefined ? { style: b.style } : {}), ...(b.op !== undefined ? { op: b.op } : {}), ...(b.w !== undefined ? { w: b.w } : {}) });
  }
  return d.okJson({ ok: true, ...cur }, origin);
}
