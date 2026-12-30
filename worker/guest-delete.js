/* ============================================================================
   ishur.io · guest-delete.js · a client takes a guest off the list (30/12/2026)
   ----------------------------------------------------------------------------
   Richard 30/12: "שלקוח יוכל למחוק רשומה. אבל לשאול אם הוא בטוח. ולשמור שהוא מחק: לתעד,
   שלא יבואו ויגידו 'מחקתם לנו'. ושיהיה 'מחוקים' כדי שיוכלו לשחזר או לראות."

   THE ROW IS NEVER ERASED. It is the same reversible mark /api/guest-remove-dup has used since
   19/11: the row's event cell (אורחים!AC, index 28) is rewritten, so the row stops being a row
   of the event. Every reader of the sheet picks an event's guests by `row[28] === token`
   (waves, reminders, day-before, thank-you, call rounds, retries, the board's "+" sends, SMS,
   counts, seating, the door list, exports), so a marked row is out of all of them by
   construction. Restore writes the token back; nothing else on the row was touched, except the
   call status (V), which is kept in the record and written back.

     AC = 'removed-del:<tok8>'        deleted, never contacted  → its place in the package is free
     AC = 'removed-del:<tok8>:used'   deleted after we wrote to / rang / got an answer from this
                                      guest → the place stays used (delete-and-replace must not
                                      buy free sends). The fact lives in the cell: no KV, no TTL.

   KV  gdel:<token>:<gid> = { gid, name, at, by:'client'|'staff', actor, via, session, staff,
                             where:'board'|'app'|'admin', page, ip, country, ua, call_status,
                             used, late:{at, kind, outcome, party, text}|null,
                             restored:{at, by, actor, where, ip}|null }      400 days
   The lasting trail is the audit journal (auditClient's hash chain + logEvent + the change log).

   POST /api/guest-delete {token, action:'list'|'delete'|'restore', guest_id | ids[≤50], dry?}
   Token-gated like /api/guest-edit; an admin key or a team session is recorded as the team.
   Switch: GUEST_DELETE = "on" (wrangler.toml). Off or missing: no new delete, the board shows
   no "מחיקה". Rows already deleted stay out of everything, and can still be listed and restored.
   ========================================================================== */

export const MARK = 'removed-del:';
const TTL = 400 * 86400;
const MAX_IDS = 50;
const cell = (r, i) => String((r && r[i]) || '').trim();

export const guestDeleteOn = env => String((env && env.GUEST_DELETE) || '').trim().toLowerCase() === 'on';
export const markOf = (token, used) => MARK + String(token).slice(0, 8) + (used ? ':used' : '');
/* '' / a token / another removed-… mark → null */
export function parseMark(v) {
  const m = /^removed-del:([0-9a-f]{8})(:used)?$/.exec(String(v || '').trim());
  return m ? { tok8: m[1], used: !!m[2] } : null;
}
export const isDeletedRow = r => !!parseMark(r && r[28]);

/* the event's deleted rows, in sheet order */
export function deletedRows(gRows, token) {
  const t8 = String(token || '').slice(0, 8), out = [];
  (gRows || []).forEach((r, i) => { const m = parseMark(r && r[28]); if (m && m.tok8 === t8) out.push({ r, i, used: m.used }); });
  return out;
}
export const deletedCount = (gRows, token) => deletedRows(gRows, token).length;

/* the package: deleted rows that still hold a place. `have` = phones already counted (live or in the file being
   uploaded): a deleted guest who is on the list again is one invitation, not two. */
export function usedDeleted(gRows, token, { have = null, normPhone = p => String(p || '').replace(/\D/g, '') } = {}) {
  const seen = new Set(); let n = 0;
  for (const x of deletedRows(gRows, token)) {
    if (!x.used) continue;
    const p = normPhone(cell(x.r, 4));
    if (p) { if (seen.has(p) || (have && have.has(p))) continue; seen.add(p); }
    n++;
  }
  return n;
}

/* contacted, by the row alone: a wave stamp (I/J/K), an answer (P), or a call try (AD). The wsent: marks are read by the route. */
export const rowContacted = r => [8, 9, 10].some(i => cell(r, i)) || !!cell(r, 15) || (Number(cell(r, 29)) || 0) > 0;

/* a phone that is only on deleted rows → the newest such row, with the event's full token (from the events tab) */
export function findDeletedByPhone(raw, phone, normPhone = p => String(p || '').replace(/\D/g, '')) {
  const p = normPhone(phone); if (!p) return null;
  let hit = null;
  for (const r of (raw && raw.guests && raw.guests.values) || []) {
    if (!r || normPhone(r[4]) !== p) continue;
    const m = parseMark(r[28]); if (!m || !cell(r, 2)) continue;
    hit = { guest_id: cell(r, 2), name: cell(r, 3), tok8: m.tok8, rsvp: cell(r, 15) };
  }
  if (!hit) return null;
  const ev = ((raw.events && raw.events.values) || []).find(e => cell(e, 1).slice(0, 8) === hit.tok8);
  hit.token = ev ? cell(ev, 1) : '';
  return hit;
}

const key = (token, gid) => 'gdel:' + token + ':' + gid;
const jp = s => { try { return JSON.parse(s || 'null'); } catch { return null; } };
export async function readDel(env, token, gid) { return env.RATE ? jp(await env.RATE.get(key(token, gid)).catch(() => null)) : null; }
const writeDel = (env, token, gid, rec) => env.RATE.put(key(token, gid), JSON.stringify(rec), { expirationTtl: TTL });

export function uaFamily(ua) {
  const u = String(ua || '');
  const os = /iPhone|iPad|iPod/.test(u) ? 'iOS' : /Android/.test(u) ? 'Android' : /Mac OS X/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : /Linux/.test(u) ? 'Linux' : '';
  const br = /Edg\//.test(u) ? 'Edge' : /OPR\//.test(u) ? 'Opera' : /Chrome\//.test(u) ? 'Chrome' : /Firefox\//.test(u) ? 'Firefox' : /Safari\//.test(u) ? 'Safari' : '';
  return [br, os].filter(Boolean).join(' / ') || 'לא ידוע';
}

/* who + where, from the product's own recorders: actorOf (actor.js) and changeOrigin (index.js) */
async function whoWhere(env, request, b, d) {
  const a = d.actorOf ? await d.actorOf(env, request, b).catch(() => null) : null;
  const og = d.changeOrigin ? d.changeOrigin(request, b) : { by: '', page: '', ip: '', country: '', ua: '' };
  const admin = !!(b.admin_key && d.isAdmin && d.isAdmin(env, b.admin_key));
  const staff = admin || !!(a && a.kind === 'staff') || !!(og.by && /@/.test(og.by));
  const actor = staff ? 'צוות: ' + ((a && a.kind === 'staff' && (a.name || a.email)) || (/@/.test(og.by) ? og.by.split('@')[0] : 'מפתח ניהול')) : (d.actorLabel ? d.actorLabel(a) : 'הלקוח');
  return {
    by: staff ? 'staff' : 'client', actor,
    via: !staff && a ? a.via || '' : '', session: !staff && a ? a.session || '' : '', staff: staff ? ((a && a.kind === 'staff' && (a.email || a.name)) || og.by || '') : '',
    where: staff && (admin || /next\/|admin|clients/.test(og.page)) ? 'admin' : (b.from_app === true || Number(b.app) === 1) ? 'app' : 'board',
    page: og.page || '', ip: og.ip || '', country: og.country || '', ua: uaFamily(og.ua),
  };
}
const WHERE_HE = { board: 'לוח הלקוח', app: 'האפליקציה', admin: 'מסך הניהול' };
const trail = w => `${w.actor} · מ${WHERE_HE[w.where] || w.where}${w.page ? ' (' + w.page + ')' : ''} · IP ${w.ip || 'לא ידוע'}${w.country ? ' ' + w.country : ''} · ${w.ua}`;

/* d: { okJson, deny, tokenRecord, overBudget, readSnapshot(env), sheetWrite(env, data) → 'ok'|'queued'|'failed',
        logEvent, normPhone, actorOf, actorLabel, changeOrigin, isAdmin, wasSent(env, token, phone) → bool,
        room(env, token, ev) → {cap, free}, now() } */
export async function handleGuestDelete(request, env, origin, d) {
  let b = {};
  try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  const tok = String(b.token || '').trim();
  const rec = /^[0-9a-f-]{36}$/.test(tok) ? await d.tokenRecord(env, tok) : null;
  if (!rec || !env.RATE) return d.deny(404, 'unknown-token', origin);
  const action = String(b.action || '');
  if (!['list', 'delete', 'restore'].includes(action)) return d.deny(400, 'bad-action', origin);
  if (action === 'delete' && !guestDeleteOn(env)) return d.okJson({ ok: false, error: 'off', changed: false }, origin);
  const dry = b.dry === true;
  if (await d.overBudget(env, (action === 'list' || dry ? 'rl:gdell:' : 'rl:gdel:') + tok, action === 'list' || dry ? 600 : 60, 3600)) return d.deny(429, 'slow-down', origin);
  const norm = d.normPhone;
  const raw = await d.readSnapshot(env).catch(() => null);
  if (!raw || !raw.guests) return d.okJson({ ok: false, error: 'busy', changed: false }, origin);
  const gRows = raw.guests.values || [];
  const now = d.now ? d.now() : Date.now(), at = new Date(now).toISOString();

  if (action === 'list') {
    const rows = deletedRows(gRows, tok).slice(-300);
    const recs = await Promise.all(rows.map(x => readDel(env, tok, cell(x.r, 2))));
    /* the client never gets a staff name, an address or a device: only "you" or "the team" */
    const list = rows.map((x, i) => { const k = recs[i] || {}; return { id: cell(x.r, 2), name: cell(x.r, 3), seats: Number(cell(x.r, 13)) || Number(cell(x.r, 5)) || 0, at: k.at || '', by: k.by === 'staff' ? 'team' : k.by === 'client' ? 'you' : '', used: x.used, late: !!k.late, late_at: (k.late && k.late.at) || '' }; })
      .sort((a, c) => String(c.at).localeCompare(String(a.at)));
    return d.okJson({ ok: true, on: guestDeleteOn(env), n: list.length, deleted: list }, origin);
  }

  const ids = [...new Set((Array.isArray(b.ids) ? b.ids : [b.guest_id]).map(x => String(x || '').trim()).filter(Boolean))];
  if (!ids.length || ids.length > MAX_IDS || ids.some(x => x.length > 60)) return d.deny(400, 'bad-guest', origin);
  const w = await whoWhere(env, request, b, d);
  const t8 = tok.slice(0, 8);

  if (action === 'delete') {
    const plan = [], skipped = [];
    for (const gid of ids) {
      const i = gRows.findIndex(r => cell(r, 2) === gid && cell(r, 28) === tok);
      if (i < 0) { skipped.push({ id: gid, why: gRows.some(r => cell(r, 2) === gid && (parseMark(r[28]) || {}).tok8 === t8) ? 'already' : 'unknown' }); continue; }
      const r = gRows[i], phone = norm(cell(r, 4));
      const used = rowContacted(r) || !!(phone && d.wasSent && await d.wasSent(env, tok, phone));
      plan.push({ gid, i, r, phone, used, name: cell(r, 3), call: cell(r, 21) });   /* the call status is read NOW: the write below patches this very row in the cached snapshot */
    }
    const nBefore = deletedCount(gRows, tok);
    if (!plan.length) return skipped.every(s => s.why === 'unknown') ? d.deny(404, 'unknown-guest', origin) : d.okJson({ ok: true, changed: false, deleted: [], skipped, n: nBefore }, origin);
    const used_n = plan.filter(p => p.used).length;
    if (dry) return d.okJson({ ok: true, dry: true, changed: false, would: plan.length, used: used_n, skipped }, origin);
    const data = [];
    for (const p of plan) data.push({ range: `אורחים!AC${p.i + 2}`, values: [[markOf(tok, p.used)]] }, { range: `אורחים!V${p.i + 2}`, values: [['']] });
    const wr = await d.sheetWrite(env, data);
    if (wr === 'failed') return d.okJson({ ok: false, error: 'busy', changed: false }, origin);
    for (const p of plan) {
      const prev = await readDel(env, tok, p.gid);
      await writeDel(env, tok, p.gid, { gid: p.gid, name: p.name, at, ...w, call_status: p.call, used: p.used, late: null, restored: null, times: ((prev && prev.times) || 0) + 1 }).catch(() => {});
      await env.RATE.delete('awaitparty:' + p.gid).catch(() => {});   /* a "כמה תהיו?" nudge that was waiting for this guest */
      await d.logEvent(env, { area: w.by === 'staff' ? 'צוות בלוח לקוח' : 'לוח לקוח', action: w.by === 'staff' ? 'הצוות מחק מוזמן מהרשימה' : 'הלקוח מחק מוזמן מהרשימה', ok: true, review: true, token: tok, phone: p.phone, ref: p.gid, req: request,
        detail: `${p.name || 'ללא שם'} · ${p.gid} · שורה ${p.i + 2}${cell(p.r, 15) ? ' · תשובה: ' + cell(p.r, 15) : ''}${p.used ? ' · המקום בחבילה נשאר מנוצל' : ' · המקום בחבילה התפנה'} · ${trail(w)}${wr === 'queued' ? ' · הכתיבה לגיליון בתור' : ''}` }).catch(() => {});
    }
    await env.RATE.delete('ciids:' + tok).catch(() => {});   /* the check-in's list of this event's guest ids */
    return d.okJson({ ok: true, changed: true, action, deleted: plan.map(p => ({ id: p.gid, name: p.name, used: p.used })), used: used_n, skipped, by: w.by, where: w.where, queued: wr === 'queued', n: nBefore + plan.length }, origin);
  }

  /* restore: the token goes back into the row's event cell; answers, table, notes were never touched */
  const live = gRows.filter(r => cell(r, 28) === tok);
  const livePhones = new Set(live.map(r => norm(cell(r, 4))).filter(Boolean));
  const ev = ((raw.events && raw.events.values) || []).find(e => cell(e, 1) === tok);
  const room = d.room ? await d.room(env, tok, ev) : { cap: 0, free: 0 };
  let held = live.length + usedDeleted(gRows, tok, { normPhone: norm });
  const nWas = deletedCount(gRows, tok);
  const plan = [], skipped = [];
  for (const gid of ids) {
    const i = gRows.findIndex(r => cell(r, 2) === gid && (parseMark(r[28]) || {}).tok8 === t8);
    if (i < 0) { skipped.push({ id: gid, why: gRows.some(r => cell(r, 2) === gid && cell(r, 28) === tok) ? 'already' : 'unknown' }); continue; }
    const r = gRows[i], phone = norm(cell(r, 4)), m = parseMark(r[28]);
    if (phone && livePhones.has(phone)) { skipped.push({ id: gid, why: 'duplicate' }); continue; }
    /* never two live rows on one guest id (answers and tables are written by id) */
    if (gRows.some(x => cell(x, 2) === gid && cell(x, 28) === tok)) { skipped.push({ id: gid, why: 'duplicate' }); continue; }
    /* a place that was freed may have been taken since: the same ceiling as an upload (package + the free extras) */
    if (!m.used && room.cap && held + 1 > room.cap + (room.free || 0)) { skipped.push({ id: gid, why: 'full' }); continue; }
    if (!m.used) held++;
    if (phone) livePhones.add(phone);
    plan.push({ gid, i, r, phone, name: cell(r, 3) });
  }
  if (!plan.length) return skipped.length && skipped.every(s => s.why === 'unknown') ? d.deny(404, 'unknown-guest', origin)
    : d.okJson({ ok: skipped.every(s => s.why === 'already'), changed: false, error: skipped.find(s => s.why !== 'already') ? skipped.find(s => s.why !== 'already').why : undefined, restored: [], skipped, n: nWas }, origin);
  if (dry) return d.okJson({ ok: true, dry: true, changed: false, would: plan.length, skipped }, origin);
  const recs = await Promise.all(plan.map(p => readDel(env, tok, p.gid)));
  const data = [];
  plan.forEach((p, k) => { data.push({ range: `אורחים!AC${p.i + 2}`, values: [[tok]] }); const cs = (recs[k] && recs[k].call_status) || ''; if (cs) data.push({ range: `אורחים!V${p.i + 2}`, values: [[cs]] }); });
  const wr = await d.sheetWrite(env, data);
  if (wr === 'failed') return d.okJson({ ok: false, error: 'busy', changed: false }, origin);
  for (let k = 0; k < plan.length; k++) {
    const p = plan[k], prev = recs[k] || { gid: p.gid, name: p.name };
    await writeDel(env, tok, p.gid, { ...prev, restored: { at, by: w.by, actor: w.actor, where: w.where, page: w.page, ip: w.ip, country: w.country, ua: w.ua } }).catch(() => {});
    await d.logEvent(env, { area: w.by === 'staff' ? 'צוות בלוח לקוח' : 'לוח לקוח', action: w.by === 'staff' ? 'הצוות שחזר מוזמן שנמחק' : 'הלקוח שחזר מוזמן שנמחק', ok: true, review: true, token: tok, phone: p.phone, ref: p.gid, req: request,
      detail: `${p.name || 'ללא שם'} · ${p.gid} · שורה ${p.i + 2}${prev.at ? ' · נמחק ב-' + String(prev.at).slice(0, 16) + ' ע"י ' + (prev.actor || '') : ''}${prev.late ? ' · ענה אחרי המחיקה' : ''} · ${trail(w)}${wr === 'queued' ? ' · הכתיבה לגיליון בתור' : ''}` }).catch(() => {});
  }
  await env.RATE.delete('ciids:' + tok).catch(() => {});
  return d.okJson({ ok: true, changed: true, action, restored: plan.map(p => ({ id: p.gid, name: p.name })), skipped, by: w.by, where: w.where, queued: wr === 'queued', n: Math.max(0, nWas - plan.length) }, origin);
}

/* A deleted guest answered a message that had already gone out. The answer is kept (on the row, through the same
   writer as any answer, and in the record); the guest stays deleted and NOTHING is sent back.
   d: { writeReply(env, guest, outcome, party) → bool, logEvent, now() } */
export async function lateAnswer(env, d, del, parsed, text = '') {
  const now = d.now ? d.now() : Date.now();
  const isRsvp = !!(parsed && parsed.kind === 'rsvp' && parsed.outcome);
  let stored = false;
  if (isRsvp && d.writeReply) stored = !!(await d.writeReply(env, { guest_id: del.guest_id, token: del.token, name: del.name, by_client: true, answer_label: 'ענה אחרי המחיקה' }, parsed.outcome, parsed.party != null ? parsed.party : null).catch(() => false));
  if (del.token && env.RATE) {
    const rec = (await readDel(env, del.token, del.guest_id)) || { gid: del.guest_id, name: del.name, at: '', by: '' };
    rec.late = { at: new Date(now).toISOString(), kind: (parsed && parsed.kind) || 'text', outcome: isRsvp ? parsed.outcome : '', party: isRsvp && parsed.party != null ? parsed.party : null, text: String(text || '').slice(0, 120), stored };
    await writeDel(env, del.token, del.guest_id, rec).catch(() => {});
  }
  await d.logEvent(env, { area: 'ווצאפ', action: 'מוזמן שנמחק מהרשימה ענה: התשובה נשמרה, לא נשלח דבר', ok: true, token: del.token, ref: del.guest_id,
    detail: `${del.name || 'ללא שם'} · ${del.guest_id}${isRsvp ? ' · ' + parsed.outcome + (parsed.party ? ' · ' + parsed.party : '') : ''}${text ? ' · ' + String(text).slice(0, 80) : ''}` }).catch(() => {});
  return { ok: true, stored, late: true };
}
