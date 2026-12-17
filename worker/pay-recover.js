/* ============================================================================
   ishur.io · pay-recover.js · a paid order whose handler died half-way (17/12/2026)
   ----------------------------------------------------------------------------
   Incident 17/12/2026: a ₪99 package was paid at 05:27 UTC. The handler wrote
   grow:<ref>, paid:<token> and token:<token>, and then stopped inside the
   clients-list write (a network call with no time limit). No event row, no
   invoice, no alert. Grow's retry was answered "duplicate" (grow:<ref> is
   written before the work), and the paid_no_row watchdog never heard of the
   payment (paypend:<ref> is written only inside the writer). The client was
   found 4.5 hours later by chance.

   This sweep runs with the ten-minute cron. It finds such a payment by what the
   handler leaves behind, and puts it through the same path once more.

   How a lost payment is found (no key is ever counted):
     · every Grow notice is kept as it arrived under ipnraw:<ms> (14 days). The
       time is in the key name, so only notices 10 minutes to 48 hours old are
       opened. (KV list() can lag a write by a minute: nothing younger than 10
       minutes is touched.)
     · grow:<ref> holds an event token (not 'addon' / 'design' / nothing) = the
       handler went down the new-package path for this notice.
     · the events sheet (the snapshot the worker already reads) has no row with
       this reference or this token. A snapshot that could not be read, is stale,
       or is older than the payment is "unknown": nothing happens, the next run
       looks again.

   What it does with one (at most once per reference, marker payrecover:<ref>):
     · the first run reached the writer or went past it (paypend:<ref>,
       pend:<token>, invoice:<token>, invq:<token> or paywa:<ref> exists) →
       NO re-run. An invoice may already exist (Morning does not dedupe), and
       Make does not dedupe an event row. Slack is told; a person decides.
     · otherwise → the marker is written first ("started"), then the stored
       notice is run again with the same token (_simulated + _force + _token,
       what /api/ipn-replay does by hand). The payment path leaves the lead
       open on a forced re-run, so after a good one the sweep closes the monday
       lead itself (deps.closeLead). Result → the marker and one
       alert: recovered (the quiet technical lane) or not recovered (Slack).
     · a marker that still says "started" on a later run = the re-run died too:
       one Slack alert, and it is never tried again.
   Test payments (TEST- references, test phones, _simulated notices) are skipped.
   ========================================================================== */
import { findPaidRow, pendKey } from './pay-direct.js';

export const RAW_PREFIX = 'ipnraw:';
export const MARK_PREFIX = 'payrecover:';
export const SEEN_KEY = 'payrecover:seen';
export const MIN_AGE_MS = 10 * 60e3;
export const MAX_AGE_MS = 48 * 3600e3;
export const MARK_TTL = 30 * 86400;
export const ALERT_KEY = 'paid_recovered';   /* slack.js TECH_ALERT_KEYS: a payment that was put right by itself stays out of Slack */
const MAX_REPLAYS = 3;                        /* per run: a cron invocation has a budget */
const MAX_PAGES = 10;
const SEEN_MAX = 800;
const UUID = /^[0-9a-f-]{36}$/;

const s = v => (v == null ? '' : String(v)).trim();
const digits = p => { const d = s(p).replace(/\D/g, ''); return d.startsWith('972') ? d : d.startsWith('0') ? '972' + d.slice(1) : d; };
/* the same fields, in the same order, the payment handler reads */
export const refOf = flat => s(flat.asmachta || flat.transactionId || flat.transactionToken || flat.paymentId || flat.processToken || flat.processId);
const phoneOf = flat => digits(flat.payerPhone || flat.phone || flat.customerPhone || flat.cell);
const nameOf = flat => s(flat.fullName || flat.payerName || [flat.firstName, flat.lastName].filter(Boolean).join(' '));
const sumOf = flat => s(flat.sum || flat.amount || flat.paymentSum || flat.price);
const markKey = ref => MARK_PREFIX + ref.replace(/[^\w.-]/g, '_').slice(0, 80);

async function kjson(env, k) { try { return JSON.parse((await env.RATE.get(k)) || 'null'); } catch { return null; } }
const has = async (env, k) => { try { return (await env.RATE.get(k)) != null; } catch { return true; } };   /* a read that failed counts as "there": the safe side is not to re-run */

/* every ipnraw key whose time is inside the window, oldest first */
async function rawKeys(env, now) {
  const out = [];
  let cursor;
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await env.RATE.list({ prefix: RAW_PREFIX, limit: 1000, ...(cursor ? { cursor } : {}) });
    for (const k of (page && page.keys) || []) {
      const at = Number(k.name.slice(RAW_PREFIX.length));
      if (Number.isFinite(at) && now - at >= MIN_AGE_MS && now - at <= MAX_AGE_MS) out.push({ name: k.name, at });
    }
    if (!page || page.list_complete || !page.cursor) break;
    cursor = page.cursor;
  }
  return out;
}

/* deps: { closeLead(env, {phone, token, ref, sum, name}) → [what was closed], process(flat) → Response, readSnapshot(env) → raw, snapInfo(raw) → {at, stale}, isTestPhone(env, phone),
           alert(env, where, what, detail, opts), log(env, e), now }
   → { looked, lost, recovered, failed, held, hung, unknown } */
export async function sweepLostPayments(env, d = {}) {
  const out = { looked: 0, lost: 0, recovered: 0, failed: 0, held: 0, hung: 0, unknown: 0 };
  if (!env || !env.RATE || typeof env.RATE.list !== 'function' || !d.process) return out;
  const now = d.now || Date.now();
  const alert = d.alert || (async () => {}), log = d.log || (async () => {});
  const keys = await rawKeys(env, now).catch(() => []);
  if (!keys.length) return out;

  /* notices that are settled for good (a row exists, not a package, a test, already handled) are not opened again */
  const seenOld = (await kjson(env, SEEN_KEY)) || [];
  const seen = new Set(Array.isArray(seenOld) ? seenOld : []);
  const settled = [];
  const refs = new Set();
  let snap, replays = 0;
  const rows = async () => {
    if (snap !== undefined) return snap;
    snap = null;
    try {
      const raw = await d.readSnapshot(env);
      const info = raw && d.snapInfo ? d.snapInfo(raw) : null;
      const v = raw && raw.events && raw.events.values;
      if (Array.isArray(v) && !(info && info.stale)) snap = { values: v, at: info && info.at ? Date.parse(info.at) : now };
    } catch {}
    return snap;
  };

  for (const k of keys) {
    if (seen.has(k.name)) continue;
    out.looked++;
    let flat = null; try { flat = JSON.parse(await env.RATE.get(k.name)); } catch {}
    if (!flat || typeof flat !== 'object') { settled.push(k.name); continue; }   /* cut at 8000 characters or gone: nothing to run */
    const ref = refOf(flat), phone = phoneOf(flat);
    if (!ref || !phone || flat._simulated || /^TEST-/i.test(ref) || (d.isTestPhone && d.isTestPhone(env, phone))) { settled.push(k.name); continue; }
    if (refs.has(ref)) { settled.push(k.name); continue; }   /* Grow repeated the notice: one reference, one look */
    refs.add(ref);
    const token = s(await env.RATE.get('grow:' + ref).catch(() => null));
    if (!UUID.test(token)) { settled.push(k.name); continue; }   /* an add-on, a design payment, a payment that was not ours, or a clean writer failure (Grow's retry is a new notice) */

    const mk = markKey(ref);
    const mark = await kjson(env, mk);
    const who = `${nameOf(flat) || phone} · ₪${sumOf(flat) || '?'} · אסמכתא ${ref} · אירוע ${token.slice(0, 8)}`;
    if (mark) {
      if (mark.state === 'started' && now - (Number(mark.at) || 0) >= MIN_AGE_MS) {
        out.hung++;
        await env.RATE.put(mk, JSON.stringify({ ...mark, state: 'hung', seen: now }), { expirationTtl: MARK_TTL }).catch(() => {});
        await alert(env, 'תשלום Grow', `שולם ואין אירוע: ההרצה החוזרת האוטומטית התחילה ולא הסתיימה · ${who}\n\n🔴 *נדרשת פעולה ממך:* לבדוק אם נוצר אירוע / חשבונית, ואם לא, להריץ ipn-replay ידנית עם הטוקן.`, `ref=${ref} token=${token.slice(0, 8)}`, { oneoff: true, important: true });
        settled.push(k.name);
      } else if (mark.state !== 'started') settled.push(k.name);
      continue;
    }

    const sn = await rows();
    if (!sn || sn.at < k.at) { out.unknown++; continue; }   /* the sheet was not read (or the copy is older than the payment): nothing opens */
    if (findPaidRow(sn.values, { ref, token }).row) { settled.push(k.name); continue; }

    out.lost++;
    /* did the first run reach the writer, or go past it? then an invoice / an event row may already be on its way */
    const traces = [];
    for (const [key, label] of [[pendKey(ref), 'הגיע לכתיבה'], ['pend:' + token, 'עבר את הכתיבה'], ['invoice:' + token, 'חשבונית קיימת'], ['invq:' + token, 'חשבונית בתור'], ['paywa:' + ref, 'הסתיים']]) {
      if (await has(env, key)) traces.push(label);
    }
    if (traces.length) {
      out.held++;
      await env.RATE.put(mk, JSON.stringify({ state: 'held', at: now, token, why: traces }), { expirationTtl: MARK_TTL }).catch(() => {});
      await log(env, { area: 'תשלום', action: 'שולם ואין אירוע — לא הורץ שוב אוטומטית', ok: false, review: true, phone, ref, token, detail: traces.join(' · ') });
      await alert(env, 'תשלום Grow', `שולם ואין שורת אירוע, ולא הורץ שוב אוטומטית · ${who}\n\nהריצה הראשונה התקדמה (${traces.join(', ')}), ולכן ייתכן שכבר יש חשבונית או שורה בדרך. לא מפיקים חשבונית שנייה.\n\n🔴 *נדרשת פעולה ממך:* לבדוק במורנינג ובגיליון, ואז להריץ ipn-replay ידנית אם צריך.`, `ref=${ref} token=${token.slice(0, 8)}`, { oneoff: true, important: true });
      settled.push(k.name);
      continue;
    }
    if (replays >= MAX_REPLAYS) continue;   /* the next run takes it */
    replays++;
    /* the marker first: whatever happens to the re-run, it is never started twice */
    let marked = false;
    try { await env.RATE.put(mk, JSON.stringify({ state: 'started', at: now, token }), { expirationTtl: MARK_TTL }); marked = true; } catch {}
    if (!marked) { out.unknown++; continue; }
    let status = 0, text = '';
    try {
      const res = await d.process({ ...flat, _simulated: true, _force: true, _token: token });
      status = res ? res.status : 0;
      text = res && res.text ? await res.text().catch(() => '') : '';
    } catch (e) { text = 'threw: ' + String(e && e.message).slice(0, 160); }
    const good = status === 200 && text === 'ok';
    await env.RATE.put(mk, JSON.stringify({ state: good ? 'done' : 'failed', at: now, end: Date.now(), token, result: `${status} ${text}`.slice(0, 120) }), { expirationTtl: MARK_TTL }).catch(() => {});
    await log(env, { area: 'תשלום', action: good ? 'תשלום שנתקע באמצע שוחזר אוטומטית' : 'שחזור אוטומטי של תשלום שנתקע נכשל', ok: good, review: !good, phone, ref, token, detail: `${k.name} → ${status} ${text}`.slice(0, 300) });
    if (good) {
      out.recovered++;
      let lead = []; if (d.closeLead) { try { lead = (await d.closeLead(env, { phone, token, ref, sum: sumOf(flat), name: nameOf(flat) })) || []; } catch { lead = ['threw']; } }
      await alert(env, 'תשלום Grow', `תשלום ששולם ולא נפתח לו אירוע שוחזר אוטומטית · ${who}`, `התשלום התקבל ב-${new Date(k.at).toISOString().slice(0, 16).replace('T', ' ')} UTC · הורץ שוב באותו טוקן · ליד: ${lead.join(', ') || 'לא נמצא ליד פתוח'} · לוודא שהלקוח לא קיבל שיחת מכירה בינתיים`, { key: ALERT_KEY });
    } else {
      out.failed++;
      await alert(env, 'תשלום Grow', `שולם ואין אירוע, והשחזור האוטומטי נכשל · ${who}\n\n🔴 *נדרשת פעולה ממך:* להריץ ipn-replay ידנית עם הטוקן. לא ינוסה שוב אוטומטית.`, `ref=${ref} token=${token.slice(0, 8)} · ${status} ${text}`.slice(0, 300), { oneoff: true, important: true });
    }
    settled.push(k.name);
  }

  if (settled.length) {
    const live = new Set(keys.map(k => k.name));
    const next = [...[...seen].filter(n => live.has(n)), ...settled].slice(-SEEN_MAX);
    await env.RATE.put(SEEN_KEY, JSON.stringify(next), { expirationTtl: 3 * 86400 }).catch(() => {});
  }
  return out;
}
