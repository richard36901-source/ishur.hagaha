/* ============================================================================
   ishur.io · pay-direct.js · a paid order becomes an event row without Make (04/12/2026)
   ----------------------------------------------------------------------------
   Why: the event row of a paid order was written only by Make scenario 7150277
   ("1 · תשלום Grow → לקוח + אירוע + חשבונית", hook 3628595 = HOOK_GROW). Make was
   down / out of credits / disabled three times; a customer who paid got no event
   and nobody was told.

   What Make does with the worker's clean payment (blueprint read 04/12/2026):
     1. addRow to 'אירועים' (USER_ENTERED, INSERT_ROWS):
          A clientId · B token · C name · D phone · H "כן" · I sum ·
          Z "נוצר אוטומטית מתשלום Grow · <paidAt>" · AF planText · AG tier · AT ref
     2. isNewClient = "yes" → addRow to 'לקוחות': A "כן" · B clientId · C name ·
        E phone · H token. (The worker's upsertClientRow already does this before
        the hook is called, so it is not repeated here.)
     3. Every row of 'לידים - לא סגרו' whose column C contains the phone without
        its 972 (max 20) → updateRow on the new event row, only what is missing:
          C  = name, else the lead's B
          F  = the lead's E (occasion), new clients only
          AF = planText, else the lead's N
          AG = tier, else the lead's F
     No message, no invoice, no Monday update: those are all in the worker already.

   This module writes the same row (step 1 with step 3 folded in) straight to
   Google with the service account that sheetsdirect.js already uses.

   Switch: KV cfg:pay_direct = {"value":"on"} AND GOOGLE_SA set. Default OFF:
   with the switch off the payment goes to Make exactly as before.

   No two rows for one payment (the dedupe key):
     · the payment reference (column AT) is the identity of a payment: it is the
       same on Grow's retry and on an admin replay, whoever wrote the first row
       (this code or Make). The token (column B) is checked too, because a long
       all-digit reference loses precision as a sheet number.
     · the row is looked for in a fresh read from Google right before the append.
     · the first token minted for a reference is kept (paydirect:tok:<ref>), so a
       retry after an unknown outcome reuses it instead of minting a second event.
     · ON means "instead of Make", never "as well as": Make's addRow does not
       dedupe. Make is the fallback only when nothing was written (no token,
       401/403, the pre-read failed) and no append for this reference was ever
       sent with an unknown outcome (paydirect:sent:<ref>).
       A timeout / 5xx on the append may have been applied: it is re-read, and if
       the row is still not there the answer is a failure (Grow retries, Slack is
       told) and never a second writer.

   Watchdog (payWatch, brain check paid_no_row): every payment that reaches the
   writer is noted under paypend:<ref>, in BOTH modes. Still no row with that
   reference or token 5 minutes later → one P1 line in Slack (key stuck:paid:…,
   which passes the strict gate). It closes by itself when the row appears. A
   failed read is "unknown": nothing opens and nothing closes.
   ========================================================================== */
import { writeToken } from './sheetsdirect.js';
import { parseSa, accessToken, PROD_SHEET_ID } from './gsheets.js';
import { sheetStrip } from './lib.js';
import { markSnapDirty } from './snapshot.js';
import { withRun } from './ops-run.js';
import { logEvent as journal } from './evlog.js';

const API = 'https://sheets.googleapis.com/v4/';
export const EVENTS_TAB = 'אירועים';
export const LEADS_TAB = 'לידים - לא סגרו';
export const CFG_KEY = 'cfg:pay_direct';
export const STICKY_PREFIX = 'paydirect:tok:';
export const PEND_PREFIX = 'paypend:';
export const SENT_PREFIX = 'paydirect:sent:';
export const WATCH_AFTER_MS = 5 * 60e3;
export const PEND_MAX_AGE_MS = 30 * 86400e3;
const PEND_MAX = 200;
/* the columns Make's addRow fills (0-based) */
export const COL = { clientId: 0, token: 1, name: 2, phone: 3, occasion: 5, paid: 7, sum: 8, note: 25, plan: 31, tier: 32, ref: 45 };
const ROW_LEN = 46;

const sheetOf = env => String((env && env.SHEET_ID) || PROD_SHEET_ID);
const s = v => (v == null ? '' : String(v)).trim();
/* a reference as the sheet gives it back: USER_ENTERED stores digits as a number, so leading zeros are gone */
export const refKey = v => { const x = s(v); return /^\d+$/.test(x) ? x.replace(/^0+(?=\d)/, '') : x; };
const keyPart = v => refKey(v).replace(/[^\w.-]/g, '_').slice(0, 80);

export async function payDirectOn(env) {
  if (!env || !env.GOOGLE_SA || !env.RATE) return false;
  try { const v = JSON.parse((await env.RATE.get(CFG_KEY)) || 'null'); return !!v && (v.value === 'on' || v.value === true); } catch { return false; }
}

/* the token already minted for this payment reference (a retry reuses it), or null */
export async function payTokenFor(env, ref) {
  if (!env || !env.RATE || !s(ref)) return null;
  try { const t = await env.RATE.get(STICKY_PREFIX + keyPart(ref)); return t && /^[0-9a-f-]{36}$/.test(t) ? t : null; } catch { return null; }
}

/* ── pure: the row ───────────────────────────────────────────────────────── */
/* typed text must not arrive as a formula (the same stripping lib.js makeWriterBody applies on the way to HOOK_GROW) */
const cell = v => { const x = sheetStrip(s(v)); return x === '' ? null : x; };

/* the lead rows Make's filter would match: column C contains the phone without its 972; the first 20 */
export function leadMatches(leadRows, phone) {
  const tail = s(phone).slice(3);
  if (tail.length < 7) return [];
  return (leadRows || []).filter(r => s((r || [])[2]).includes(tail)).slice(0, 20);
}
/* what the matched leads add: each match overwrites the one before it, an empty value changes nothing */
export function leadFill(clean, leads) {
  const out = {};
  const isNew = s(clean.isNewClient) === 'yes';
  for (const r of leads || []) {
    if (!s(clean.name) && s(r[1])) out.name = s(r[1]);
    if (isNew && s(r[4])) out.occasion = s(r[4]);
    if (!s(clean.planText) && s(r[13])) out.plan = s(r[13]);
    if (!s(clean.tier) && s(r[5])) out.tier = s(r[5]);
  }
  return out;
}
/* the event row, column for column what Make writes; null = the cell is left alone */
export function eventRow(clean, fill = {}) {
  const row = new Array(ROW_LEN).fill(null);
  row[COL.clientId] = cell(clean.clientId);
  row[COL.token] = cell(clean.token);
  row[COL.name] = cell(s(clean.name) || fill.name);
  row[COL.phone] = s(clean.phone) || null;   /* a phone is never stripped (lib.js PHONE_KEYS) */
  row[COL.occasion] = cell(fill.occasion);
  row[COL.paid] = 'כן';
  row[COL.sum] = cell(clean.sum);
  row[COL.note] = 'נוצר אוטומטית מתשלום Grow · ' + s(sheetStrip(s(clean.paidAt)));
  row[COL.plan] = cell(s(clean.planText) || fill.plan);
  row[COL.tier] = cell(s(clean.tier) || fill.tier);
  row[COL.ref] = cell(clean.ref);
  return row;
}
/* the sheet row (1-based) that already holds this payment, or 0. values = אירועים from row 2. */
export function findPaidRow(values, { ref, token }) {
  const wantRef = refKey(ref), wantTok = s(token);
  for (let i = 0; i < (values || []).length; i++) {
    const r = values[i] || [];
    if (wantRef && refKey(r[COL.ref]) === wantRef) return { row: i + 2, token: s(r[COL.token]), by: 'ref' };
    if (wantTok && s(r[COL.token]) === wantTok) return { row: i + 2, token: wantTok, by: 'token' };
  }
  return { row: 0 };
}

/* ── Google ──────────────────────────────────────────────────────────────── */
/* → {status, json} · {auth:true} on 401/403 (nothing was written) · {status:0} when the call itself failed */
async function google(env, token, path, { method = 'GET', qs = '', body } = {}, fetcher = fetch) {
  const url = API + `spreadsheets/${sheetOf(env)}/` + path + (qs ? '?' + qs : '');
  const init = { method, headers: { Authorization: 'Bearer ' + token } };
  if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
  let r;
  try { r = await fetcher(url, init); } catch { return { status: 0 }; }
  if (!r) return { status: 0 };
  if (r.status === 401 || r.status === 403) return { auth: true, status: r.status };
  let json = null; try { json = await r.json(); } catch {}
  return { status: r.status, json };
}
const range = (tab, a1) => encodeURIComponent(`${tab}!${a1}`);
/* the rows of אירועים as stored (numbers unformatted, so a long reference is not shown as 1.2E+11) */
async function readEvents(env, token, fetcher) {
  const g = await google(env, token, `values/${range(EVENTS_TAB, 'A2:AT')}`, { qs: 'valueRenderOption=UNFORMATTED_VALUE' }, fetcher);
  if (g.auth) return { auth: true };
  if (g.status !== 200 || !g.json) return { error: g.status || 'network' };
  return { values: Array.isArray(g.json.values) ? g.json.values : [] };
}
async function readLeads(env, token, fetcher) {
  const g = await google(env, token, `values/${range(LEADS_TAB, 'A2:Z')}`, {}, fetcher);
  return g.status === 200 && g.json && Array.isArray(g.json.values) ? g.json.values : null;
}

/* ── the watch list: one KV key per payment reference (no shared key to lose an update on) ── */
export const pendKey = ref => PEND_PREFIX + keyPart(ref);   /* 17/12 pay-recover.js reads it: "this payment reached the writer" */
async function pendGet(env, key) { try { const v = JSON.parse((await env.RATE.get(key)) || 'null'); return v && typeof v === 'object' && v.ref ? v : null; } catch { return null; } }
const pendPut = (env, e) => env.RATE.put(pendKey(e.ref), JSON.stringify(e), { expirationTtl: 35 * 86400 });
/* every payment still waiting for its row (list() may lag a write by a minute; the check only acts on entries 5 minutes old) */
async function pendLoad(env) {
  if (!env || !env.RATE || typeof env.RATE.list !== 'function') return [];
  let names = [];
  try { const l = await env.RATE.list({ prefix: PEND_PREFIX, limit: PEND_MAX }); names = ((l && l.keys) || []).map(k => k.name); } catch { return []; }
  return (await Promise.all(names.map(n => pendGet(env, n)))).filter(Boolean);
}
/* one entry per reference: a retry that minted another token replaces the entry and keeps its age */
async function pendNote(env, clean, now) {
  const ref = refKey(clean.ref);
  if (!ref || !env || !env.RATE) return;
  const old = await pendGet(env, pendKey(ref));
  await pendPut(env, { ref, token: s(clean.token), name: s(clean.name).slice(0, 60), sum: s(clean.sum).slice(0, 12), at: old ? old.at : now, ...(old && old.alerted ? { alerted: true } : {}) });
}
async function pendDrop(env, ref) { if (env && env.RATE && refKey(ref)) await env.RATE.delete(pendKey(ref)); }

/* ── the writer ──────────────────────────────────────────────────────────── */
/* → {ok:true,row,dup?} · {fallback:why} (nothing written, Make may take it) · {ok:false,why} */
async function directWrite(env, clean, fetcher, mark) {
  const token = await writeToken(env, fetcher).catch(() => null);
  if (!token) return { fallback: 'no-google-token' };
  const before = await readEvents(env, token, fetcher);
  if (before.auth) return { fallback: 'google-refused' };
  if (before.error) return { fallback: 'read-failed:' + before.error };
  const hit = findPaidRow(before.values, clean);
  if (hit.row) return { ok: true, dup: true, row: hit.row, by: hit.by };
  const leads = await readLeads(env, token, fetcher).catch(() => null);
  const row = eventRow(clean, leads ? leadFill(clean, leadMatches(leads, clean.phone)) : {});
  await mark.sending();
  const a = await google(env, token, `values/${range(EVENTS_TAB, 'A1')}:append`, { method: 'POST',
    qs: 'valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS', body: { values: [row] } }, fetcher);
  if (a.auth) { await mark.refused(); return { fallback: 'google-refused' }; }
  if (a.status === 200 && a.json && a.json.updates && Number(a.json.updates.updatedRows) >= 1) {
    const m = /!\D*(\d+)/.exec(String(a.json.updates.updatedRange || ''));
    return { ok: true, row: m ? Number(m[1]) : 0, leads: leads ? undefined : 'not-read' };
  }
  /* the outcome is unknown (timeout, 5xx, 429, an odd body): look again before saying anything */
  const after = await readEvents(env, token, fetcher);
  const again = after.values ? findPaidRow(after.values, clean) : { row: 0 };
  if (again.row) return { ok: true, row: again.row, confirmed_by: 'reread' };
  return { ok: false, why: 'append-' + (a.status || 'network') + (after.values ? '' : ':reread-failed') };
}

/* The one call the payment handler makes. Never throws.
   clean    = the payload the handler used to post to HOOK_GROW
   makePost = async () => boolean — the post to Make as it was (the fallback, and the whole path when the switch is off)
   → { ok, via: 'make' | 'direct' | 'make-fallback', row?, dup?, why? } */
export async function payDirectWrite(env, clean, deps = {}) {
  const now = deps.now || Date.now();
  const fetcher = deps.fetcher || fetch;
  const log = deps.logEvent || journal;
  const makePost = async () => { try { return !!(deps.makePost && await deps.makePost()); } catch { return false; } };
  const base = { phone: s(clean && clean.phone), ref: s(clean && clean.ref), token: s(clean && clean.token) };
  try { await pendNote(env, clean || {}, now); } catch {}
  let on = false; try { on = await payDirectOn(env); } catch {}
  if (!on) return { ok: await makePost(), via: 'make' };

  let out;
  try {
    out = await withRun(env, 'pay_direct', async (run) => {
      const sticky = STICKY_PREFIX + keyPart(clean.ref), sentKey = SENT_PREFIX + keyPart(clean.ref);
      if (!(await env.RATE.get(sticky).catch(() => null))) await env.RATE.put(sticky, base.token, { expirationTtl: 30 * 86400 }).catch(() => {});
      /* an append for this reference already left once and nobody saw how it ended */
      const sentBefore = !!(await env.RATE.get(sentKey).catch(() => null));
      const mark = {
        sending: () => env.RATE.put(sentKey, new Date(now).toISOString(), { expirationTtl: 30 * 86400 }).catch(() => {}),
        refused: () => (sentBefore ? null : env.RATE.delete(sentKey).catch(() => {})),   /* 401/403: this one certainly wrote nothing */
      };
      let r;
      try { r = await directWrite(env, clean, fetcher, mark); } catch (e) { r = { ok: false, why: 'threw:' + String(e && e.message).slice(0, 80) }; }
      if (r.fallback) {
        /* nothing was written now. Make takes it, unless an earlier append may have landed: a second writer could double the row. */
        if (sentBefore) { run.count('failed'); return { ok: false, via: 'direct', why: r.fallback + ':retry-not-sent-to-make' }; }
        const ok = await makePost();
        run.count('fallback');
        return { ok, via: 'make-fallback', why: r.fallback };
      }
      run.count(r.ok ? (r.dup ? 'dup' : 'written') : 'failed');
      return { via: 'direct', ...r };
    }, { triggered_by: 'ipn' });
  } catch (e) { out = { ok: false, via: 'direct', why: 'threw:' + String(e && e.message).slice(0, 80) }; }

  try {
    if (out.via === 'direct' && out.ok) {
      await markSnapDirty(env, 'all').catch(() => {});
      await pendDrop(env, clean.ref).catch(() => {});
      await log(env, { area: 'תשלום', action: out.dup ? 'שורת האירוע כבר בגיליון — לא נכתבה שוב (ישיר, בלי Make)' : 'שורת האירוע נכתבה לגיליון ישירות (בלי Make)', ok: true, ...base,
        detail: `שורה ${out.row || '?'}${out.by ? ' · זוהה לפי ' + (out.by === 'ref' ? 'אסמכתא' : 'טוקן') : ''}${out.confirmed_by ? ' · אומת בקריאה חוזרת' : ''}${out.leads ? ' · לשונית הלידים לא נקראה, בלי העשרה' : ''}` });
    } else if (out.via === 'make-fallback') {
      await log(env, { area: 'תשלום', action: 'כתיבה ישירה לא התאפשרה — התשלום הועבר ל-Make', ok: !!out.ok, review: true, ...base, detail: s(out.why) });
    } else if (!out.ok) {
      await log(env, { area: 'תשלום', action: 'כתיבת שורת האירוע לגיליון נכשלה (ישיר, בלי Make)', ok: false, review: true, ...base, detail: s(out.why) });
      if (deps.alert) await deps.alert(env, 'תשלום Grow', 'שורת האירוע של תשלום לא נכתבה לגיליון (כתיבה ישירה נכשלה). Grow ינסה שוב; אם לא — להריץ ipn-replay', `ref=${base.ref} phone=${base.phone} sum=${s(clean.sum)} · ${s(out.why)}`, { oneoff: true, important: true });
    }
  } catch {}
  return out;
}

/* ── the watchdog ────────────────────────────────────────────────────────── */
/* the rows of אירועים for the check: Google directly when the service account is set, else the snapshot the brain already reads. null = unknown. */
async function watchRows(env, d) {
  const fetcher = d.fetcher || fetch;
  const sa = parseSa(env);
  if (sa) {
    const token = await accessToken(env, sa, fetcher).catch(() => null);
    if (token) {
      const r = await readEvents(env, token, fetcher).catch(() => null);
      if (r && r.values) return r.values;
    }
  }
  if (d.fetchSnapshot) {
    const snap = await d.fetchSnapshot(env).catch(() => null);
    const v = snap && snap.events && snap.events.values;
    if (Array.isArray(v) && v.length) return v;
  }
  return null;
}
/* Slack's 24-hour mute (slack.js muteKey) reads every digit as "#": the key spells the reference's digits as letters, so two payments never share a mute */
export const slackKeyOf = ref => 'stuck:paid:' + keyPart(ref).replace(/\d/g, d => 'ghijklmnop'[d]);
const finding = e => ({ id: 'paid_no_row:' + keyPart(e.ref), status: 'fail', severity: 'P1', slack_key: slackKeyOf(e.ref),
  title_he: `שולם ואין אירוע: ${e.name || 'לקוח'}${e.sum ? ' · ₪' + e.sum : ''} — שורת האירוע לא הגיעה לגיליון`,
  detail: `התשלום התקבל ב-${new Date(e.at).toISOString().slice(0, 16).replace('T', ' ')} UTC ואין שורה ב"אירועים" עם האסמכתא או הטוקן. הלקוח רואה "עדיין מכינים". לבדוק ש-Make (7150277) פעיל, ולהריץ ipn-replay עם הטוקן ${s(e.token).slice(0, 8)}.`,
  evidence: [`ref=${e.ref}`, `token=${s(e.token).slice(0, 8)}`, `paid_at=${new Date(e.at).toISOString()}`],
  data: { ref: e.ref, tok8: s(e.token).slice(0, 8) } });

/* → { findings, log }. deps: { now, fetcher, fetchSnapshot } */
export async function payWatch(env, deps = {}) {
  const now = deps.now || Date.now();
  const list = await pendLoad(env);
  if (!list.length) return { findings: [], log: 'תשלומים: אין תשלום שמחכה לשורת אירוע' };
  const due = e => now - (Number(e.at) || 0) >= WATCH_AFTER_MS;
  if (!list.some(e => due(e) || e.alerted)) return { findings: [], log: `תשלומים: ${list.length} בחלון 5 הדקות, עוד לא נבדקו` };
  const rows = await watchRows(env, deps);
  if (!rows) {
    /* unknown: what is already open stays open, nothing new opens */
    return { findings: list.filter(e => e.alerted).map(finding), log: 'תשלומים: הגיליון לא נקרא — לא נפתח ולא נסגר דבר' };
  }
  const findings = []; let found = 0;
  for (const e of list) {
    if (findPaidRow(rows, e).row || now - (Number(e.at) || 0) > PEND_MAX_AGE_MS) {
      if (findPaidRow(rows, e).row) found++;
      /* a retry may have replaced the entry with another token while the sheet was being read: only the entry that was checked is dropped */
      const cur = await pendGet(env, pendKey(e.ref));
      if (!cur || cur.token === e.token) await pendDrop(env, e.ref).catch(() => {});
      continue;
    }
    if (!due(e)) continue;
    if (!e.alerted) await pendPut(env, { ...e, alerted: true }).catch(() => {});
    findings.push(finding(e));
  }
  return { findings, log: `תשלומים: ${list.length} נבדקו · ${found} קיבלו שורה · ${findings.length} בלי שורה מעל 5 דקות` };
}
