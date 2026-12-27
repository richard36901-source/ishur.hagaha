/* ============================================================================
   ishur.io · clarify.js · a paid "clarification round" to an event's guests (27/12/2026)
   ----------------------------------------------------------------------------
   Richard (event 279b82f8): the client wrote one more message for her guests, pays for it through an
   event-bound link (manage-pay.js, plrec:<id>), and "the moment she pays, it goes out by itself, after the
   WhatsApp template is approved".

   One record per event: clarify:<token> = { token, plid, text, name, id, status (Meta: PENDING|APPROVED|REJECTED|FAILED),
     cutoff 'YYYY-MM-DD' (last day a message may leave), state: 'waiting'|'sending'|'done'|'expired'|'cancelled',
     total, sent_n, failed_n, skipped_n, wait, by, at }.   Index: clarify:index = [token…] (never a KV list: lists lag).

   It is NOT the invitation wording: its own key, its own template name (ishur_h_<tok8>_<n>), BODY + the house FOOTER
   only: no artwork header, no answer buttons. customtmpl:<token> is never touched.

   The gate is read from stored state on every pacer tick, never from the order of events, so a payment that lands
   before the approval (or before this code) is not lost:
     paid (plrec:<plid>.paid, not a TEST- reference) + Meta says APPROVED + the send window is open + before 19:00 +
     not a no-contact day + the event is not on hold + cutoff not passed + room in the daily cap.
   Who gets it: every guest of the event with a phone whose answer is not "לא מגיע" (read at send time), once
   (marker clar:<token>:<phone>), never a blocked / opted-out / wrong / dead number. Switch: KV clarify:off = '1'.

   Routes: POST /api/clarify {admin_key, action:'create', token, text, plid, cutoff?} → submits the template to Meta
           {action:'get'|'cancel'|'count', token}
   deps: see clarifyDeps() in index.js. ========================================================================== */
export const FOOTER = 'נשלח ע"י ishur.io · הגיע בטעות? השיבו "טעות"';
export const INDEX_KEY = 'clarify:index';
export const NO = 'לא מגיע';
const WABA = '1378764257421712';
const jp = s => { try { return JSON.parse(s); } catch { return null; } };
const TTL = { expirationTtl: 200 * 86400 };

export async function readRec(env, token) { return jp(await env.RATE.get('clarify:' + token).catch(() => null) || 'null'); }
async function writeRec(env, rec) { await env.RATE.put('clarify:' + rec.token, JSON.stringify(rec), TTL); }
async function readIndex(env) { const v = jp(await env.RATE.get(INDEX_KEY).catch(() => null) || '[]'); return Array.isArray(v) ? v : []; }
async function indexSet(env, token, on) { const cur = (await readIndex(env)).filter(t => t !== token); if (on) cur.push(token); await env.RATE.put(INDEX_KEY, JSON.stringify(cur)); }

/* everyone of the event with a phone, except who answered "לא מגיע". One entry per phone. */
export function recipients(gRows, token, normPhone = p => String(p || '').replace(/\D/g, '')) {
  const out = [], seen = new Set();
  for (const g of gRows || []) {
    if (!g || String(g[28] || '').trim() !== token) continue;
    const phone = normPhone(String(g[4] || '').trim());
    if (!phone || seen.has(phone)) continue;
    seen.add(phone);
    if (String(g[15] || '').trim() === NO) continue;
    out.push({ phone, name: String(g[3] || '').trim() });
  }
  return out;
}
export function cleanText(t) { return String(t || '').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1024); }
const paidOf = pr => !!(pr && pr.paid && pr.paid.at && !/^(TEST|SIM)-/i.test(String(pr.paid.ref || '')));

async function metaStatus(env, d, rec) {
  const j = await d.meta(env, `${rec.id}?fields=name,status,rejected_reason`, null).catch(() => null);
  return j && j.status ? { status: String(j.status).toUpperCase(), reason: String(j.rejected_reason || '') } : null;
}

export async function handleClarify(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!d.isAdmin(env, b.admin_key)) return d.deny(403, 'bad-admin-key', origin);
  const token = String(b.token || '').trim();
  if (!/^[0-9a-f-]{36}$/.test(token)) return d.deny(400, 'bad-token', origin);
  const action = String(b.action || 'get');
  let rec = await readRec(env, token);
  const pub = async r => { const pr = r && r.plid ? jp(await env.RATE.get('plrec:' + r.plid).catch(() => null) || 'null') : null; return r ? { ...r, paid: paidOf(pr), paid_at: (pr && pr.paid && pr.paid.at) || '' } : null; };
  if (action === 'get') return d.okJson({ ok: true, clarify: await pub(rec) }, origin);
  if (action === 'count') { const f = await d.eventFacts(env, token); return d.okJson({ ok: !!f, n: f ? recipients(f.gRows, token, d.normPhone).length : 0, all: f ? f.gRows.filter(g => String(g[28] || '').trim() === token).length : 0 }, origin); }
  if (action === 'cancel') {
    if (!rec) return d.okJson({ ok: false, error: 'none' }, origin);
    if (rec.state === 'sending' || rec.state === 'done') return d.okJson({ ok: false, error: 'already-going', clarify: rec }, origin);
    rec = { ...rec, state: 'cancelled', ended_at: new Date().toISOString() }; await writeRec(env, rec); await indexSet(env, token, false);
    await d.logEvent(env, { area: 'שליחה', action: 'סבב הבהרה בוטל', ok: true, token }).catch(() => {});
    return d.okJson({ ok: true, changed: true, clarify: rec }, origin);
  }
  /* 27/12 Richard ("ביום שלישי שיצאו ההודעות"): the first day it may leave. Paid + approved earlier = it waits for that day. */
  if (action === 'when') {
    /* also while it is going out: the day then holds back the guests who did not get it yet (event 279b82f8, 27/12) */
    if (!rec || !(rec.state === 'waiting' || rec.state === 'sending')) return d.okJson({ ok: false, error: rec ? 'already-going' : 'none', clarify: rec }, origin);
    const start = String(b.start || '');
    if (start && (!/^\d{4}-\d{2}-\d{2}$/.test(start) || start > rec.cutoff)) return d.okJson({ ok: false, error: 'bad-start' }, origin);
    rec = { ...rec, start, wait: '' }; await writeRec(env, rec);
    await d.logEvent(env, { area: 'שליחה', action: `סבב הבהרה: יוצא ${start ? 'מ-' + start : 'מיד כשמוכן'}`, ok: true, token }).catch(() => {});
    return d.okJson({ ok: true, changed: true, clarify: await pub(rec) }, origin);
  }
  if (action !== 'create') return d.deny(400, 'bad-action', origin);
  if (rec && (rec.state === 'sending' || rec.state === 'done')) return d.okJson({ ok: false, error: 'already-going', clarify: rec }, origin);
  const text = cleanText(b.text);
  if (text.length < 20) return d.deny(400, 'text-too-short', origin);
  if (/\{\{|\}\}/.test(text)) return d.deny(400, 'no-placeholders', origin);
  const plid = String(b.plid || '').trim();
  const pr = /^[0-9a-f]{12}$/.test(plid) ? jp(await env.RATE.get('plrec:' + plid).catch(() => null) || 'null') : null;
  if (!pr || pr.token !== token) return d.okJson({ ok: false, error: 'bad-plid' }, origin);
  const f = await d.eventFacts(env, token);
  if (!f) return d.okJson({ ok: false, error: 'no-event' }, origin);
  /* the last day a message may leave: the day before the event, unless an earlier day was asked for */
  const dayBefore = f.date ? new Date(Date.parse(f.date + 'T12:00:00Z') - 86400e3).toISOString().slice(0, 10) : '';
  const cutoff = /^\d{4}-\d{2}-\d{2}$/.test(String(b.cutoff || '')) && (!dayBefore || b.cutoff <= dayBefore) ? b.cutoff : dayBefore;
  if (!cutoff || cutoff < d.now().day) return d.okJson({ ok: false, error: 'too-late' }, origin);
  const n = ((rec && rec.n) || 0) + 1, name = `ishur_h_${token.slice(0, 8)}_${n}`;
  const j = await d.meta(env, `${WABA}/message_templates`, { name, language: 'he', category: 'UTILITY', allow_category_change: false, components: [{ type: 'BODY', text }, { type: 'FOOTER', text: FOOTER }] }).catch(() => null) || {};
  rec = { token, plid, n, name, text, id: j.id || '', status: j.id ? String(j.status || 'PENDING').toUpperCase() : 'FAILED',
    reason: j.id ? '' : String((j.error && (j.error.error_user_msg || j.error.message)) || 'submit-failed').slice(0, 200),
    cutoff, state: 'waiting', total: 0, sent_n: 0, failed_n: 0, skipped_n: 0, wait: '', by: await d.who(request, b), at: new Date().toISOString() };
  await writeRec(env, rec); await indexSet(env, token, !!j.id);
  await d.logEvent(env, { area: 'שליחה', action: j.id ? 'סבב הבהרה: הנוסח הוגש למטא' : 'סבב הבהרה: ההגשה למטא נכשלה', ok: !!j.id, review: !j.id, token, detail: `${name} · ${rec.reason || rec.status} · עד ${cutoff}` }).catch(() => {});
  return d.okJson({ ok: !!j.id, changed: true, clarify: await pub(rec), n: recipients(f.gRows, token, d.normPhone).length }, origin);
}

/* the pacer step: every 10 minutes */
export async function runClarify(env, d) {
  if (!env.RATE) return { ok: false, why: 'no-kv' };
  if (await env.RATE.get('clarify:off').catch(() => null)) return { ok: true, off: true };
  const toks = await readIndex(env);
  if (!toks.length) return { ok: true, idle: true };
  const now = d.now(), out = [];
  for (const token of toks) {
    const t8 = token.slice(0, 8);
    let rec = await readRec(env, token);
    if (!rec || !(rec.state === 'waiting' || rec.state === 'sending')) { await indexSet(env, token, false).catch(() => {}); continue; }
    const say = async (wait, text) => { if (rec.wait !== wait) { rec = { ...rec, wait }; await writeRec(env, rec); if (text) await d.slackSend(env, text, { key: 'clarify:' + wait + ':' + t8 }).catch(() => {}); } out.push({ token: t8, waiting: wait }); };
    if (now.day > rec.cutoff) {
      rec = { ...rec, state: rec.sent_n > 0 ? 'done' : 'expired', ended_at: new Date().toISOString(), wait: '' }; await writeRec(env, rec); await indexSet(env, token, false).catch(() => {});
      await d.slackSend(env, `⚠️ *סבב הבהרה לא הושלם לפני האירוע* · ${t8}\n\nיצאו ${rec.sent_n || 0} מתוך ${rec.total || '?'}. שום דבר לא יישלח באיחור.`, { key: 'clarify:expired:' + t8, sev: 'P1' }).catch(() => {});
      out.push({ token: t8, expired: true }); continue;
    }
    if (rec.start && now.day < rec.start && rec.status === 'APPROVED') { out.push({ token: t8, waiting: 'day' }); continue; }
    if (rec.status !== 'APPROVED') {
      const m = rec.id ? await metaStatus(env, d, rec) : null;
      if (m && m.status !== rec.status) {
        rec = { ...rec, status: m.status, reason: m.reason, checked: new Date().toISOString() }; await writeRec(env, rec);
        await d.logEvent(env, { area: 'שליחה', action: `סבב הבהרה: מטא ${m.status === 'APPROVED' ? 'אישרה' : m.status === 'REJECTED' ? 'דחתה' : m.status} את הנוסח`, ok: m.status !== 'REJECTED', review: m.status === 'REJECTED', token, detail: m.reason }).catch(() => {});
        if (m.status === 'REJECTED') await d.slackSend(env, `🛑 *סבב הבהרה: מטא דחתה את הנוסח* · ${t8}${m.reason ? ' · ' + m.reason : ''}\n\nשום דבר לא יישלח עד שיוגש נוסח חדש.`, { key: 'clarify:rej:' + t8, sev: 'P1' }).catch(() => {});
      }
      if (rec.status !== 'APPROVED') { out.push({ token: t8, waiting: 'template' }); continue; }
    }
    if (rec.start && now.day < rec.start) { out.push({ token: t8, waiting: 'day' }); continue; }
    const pr = jp(await env.RATE.get('plrec:' + rec.plid).catch(() => null) || 'null');
    if (!paidOf(pr)) { await say('payment'); continue; }
    if (await env.RATE.get('hold:' + token).catch(() => null)) { await say('hold'); continue; }
    const win = d.sendWindowState();
    if (!win.open || now.hm >= '19:00' || d.noContact(now.day)) { out.push({ token: t8, waiting: 'window' }); continue; }
    const cap = await d.guestCapacity(env).catch(() => null);
    let left = Math.max(0, Math.min(Number(d.pace) || 25, cap && Number.isFinite(cap.remaining) ? cap.remaining : 0));
    if (!left) { out.push({ token: t8, waiting: 'cap' }); continue; }
    const f = await d.eventFacts(env, token);
    if (!f) { out.push({ token: t8, waiting: 'no-snapshot' }); continue; }
    const guests = recipients(f.gRows, token, d.normPhone);
    if (rec.state === 'waiting') {
      rec = { ...rec, state: 'sending', started_at: new Date().toISOString(), total: guests.length, wait: '' }; await writeRec(env, rec);
      await d.logEvent(env, { area: 'שליחה', action: 'סבב הבהרה התחיל לצאת (שולם + אושר)', ok: true, token, detail: `${guests.length} מוזמנים · ${rec.name}` }).catch(() => {});
      await d.slackSend(env, `📣 *סבב הבהרה התחיל לצאת* · ${t8} · ${guests.length} מוזמנים (שולם, הנוסח אושר)`, { key: 'clarify:start:' + t8, oneoff: true }).catch(() => {});
    }
    let sent = 0, failed = 0, skipped = 0, cut = false, open = 0;
    for (const g of guests) {
      const mk = `clar:${token}:${g.phone}`;
      if (await env.RATE.get(mk)) continue;
      if (left <= 0) { cut = true; break; }
      open++;
      if (await d.phoneBlocked(env, g.phone) || await d.wrongNum(env, token, g.phone) || await env.RATE.get(`wdead:${token}:1:${g.phone}`).catch(() => null)) { open--; skipped++; await env.RATE.put(mk, 'skip', TTL).catch(() => {}); continue; }
      const wa = await d.sendTemplate(env, g.phone, rec.name, [], '', 'he', 'guests', { token, wave: 'clarify' });
      if (wa && wa.held) { cut = true; break; }
      left--;
      if (wa && wa.ok) {
        open--; sent++; await env.RATE.put(mk, '1', TTL).catch(() => {});
        if (d.noteGuestSend) await d.noteGuestSend(env, wa, token, 'clarify', g.phone, '').catch(() => {});
        if (d.addEvCost && d.msgCost) await d.addEvCost(env, token, d.msgCost(rec.name)).catch(() => {});
      } else {
        failed++;
        await d.logEvent(env, { area: 'שליחה', action: 'סבב הבהרה לאורח נכשל', ok: false, token, phone: g.phone, detail: String((wa && wa.error) || '') }).catch(() => {});
        if (wa && wa.permanent) { cut = true; await d.slackSend(env, `🛑 *סבב הבהרה נעצר:* מטא סירבה (${String((wa && wa.error) || '').slice(0, 80)}). ננסה שוב בפעימה הבאה · ${t8}`, { key: 'clarify:perm:' + t8, sev: 'P1' }).catch(() => {}); break; }
        const sk = `clarf:${token}:${g.phone}`, strikes = (Number(await env.RATE.get(sk).catch(() => 0)) || 0) + 1;
        await env.RATE.put(sk, String(strikes), { expirationTtl: 30 * 86400 }).catch(() => {});
        if (strikes >= 3) { open--; await env.RATE.put(mk, 'fail', TTL).catch(() => {}); }
      }
    }
    rec = { ...rec, sent_n: (rec.sent_n || 0) + sent, failed_n: (rec.failed_n || 0) + failed, skipped_n: (rec.skipped_n || 0) + skipped };
    if (!cut && open === 0) {
      rec = { ...rec, state: 'done', ended_at: new Date().toISOString() }; await indexSet(env, token, false).catch(() => {});
      await d.logEvent(env, { area: 'שליחה', action: 'סבב הבהרה הסתיים', ok: true, token, detail: `נשלחו ${rec.sent_n} · דולגו ${rec.skipped_n} · מתוך ${rec.total}` }).catch(() => {});
      await d.slackSend(env, `✅ *סבב הבהרה הסתיים* · ${t8} · נשלחו ${rec.sent_n} מתוך ${rec.total}${rec.skipped_n ? ` · דולגו ${rec.skipped_n} (חסומים / מספר שגוי)` : ''}`, { key: 'clarify:done:' + t8, oneoff: true }).catch(() => {});
    }
    await writeRec(env, rec);
    out.push({ token: t8, sent, failed, skipped, done: rec.state === 'done' });
  }
  return { ok: true, events: out };
}
