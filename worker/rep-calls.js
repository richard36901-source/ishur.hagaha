/* ============================================================================
   ishur.io · rep-calls.js · recorded outbound calls of the human reps (28/11/2026)
   ----------------------------------------------------------------------------
   Richard: "הקלטת שיחות יוצאות שלנו - של הנציגות - שאוכל להקליט ולשמור את זה כמו שצריך".
   A call dialled from the rep's own phone never passes through us, so it cannot be
   recorded. This is the route that can: click-to-call through Telnyx Call Control.

     rep presses "חיוג מוקלט"  →  POST /api/rep-call {action:'dial'}
       1. Telnyx rings the REP's own mobile (the number on her caller:<phone> record)
       2. she answers           → Telnyx rings the customer, caller id = REP_CALLS_FROM
       3. the customer answers  → the notice plays to the customer ("השיחה מוקלטת")
       4. the notice finished   → the two legs are bridged
       5. bridged               → recording starts (mp3, two channels: rep / customer)
       6. either side hangs up  → the other leg is closed
       7. call.recording.saved  → the file is copied into OUR archive (audit.keepCall:
                                  R2 rec/<id>, the same archive as Shir's calls) and ONE
                                  row is written to the calls log (agent = the rep's name,
                                  kind 'rep' → "נציג/ה")

   The notice is a PRE-RECORDED Hebrew file (REP_CALLS_NOTICE_URL), not Telnyx text to
   speech: Telnyx's speak command has no Hebrew in its language list (checked against
   its OpenAPI spec 28/11/2026). If the notice cannot be played the call is closed and
   nothing is recorded (house rule: nobody is recorded without hearing it).

   Guards on a dial, in this order — every one answers in Hebrew and dials nothing:
     · a signed-in person (x-ishur-user, set only by authGate) with the role sales /
       admin / client_comms (roles.js)
     · the switch cfg:rep_calls is "on" (default OFF; read fresh, no 60 s memo)
     · everything configured (Telnyx key, Call Control app, caller id, notice, public key, R2)
     · the rep has her own phone on file: caller:<phone> with her Google e-mail (the
       מוקד page, team.html). The phone is NEVER taken from the request.
     · the customer number is an Israeli number, not one of ours, not the rep's own
     · do-not-call: nocall:<phone> / block:<phone> (the same keys Shir's dialer honours)
     · never Friday 14:00 → Sunday 06:00 (shabbatHold, injected from index.js)
     · hours, Israel time: leads 10:00–20:00, clients 09:00–21:00. "Client" is decided
       HERE (the event token's own record carries this phone), never by the page.
     · one live call per rep, 40 dials per rep per hour

   KV  repcall:<id>      the call record (metadata {ended, rec} for the retention sweep)
       repopen:<id>      '1' while the call is not written to the log yet
       repbusy:<email>   the rep's live call id (TTL 2 h)
       repevt:<event id> a webhook that was already handled (TTL 2 days)
   R2  rec/<id>, rec-info/<id>.json   (audit.keepCall)

   Webhook: POST /api/telnyx-voice — Ed25519 (telnyx-signature-ed25519 over
   "<telnyx-timestamp>|<raw body>", key TELNYX_PUBLIC_KEY, 5 minutes). No key = refused.
   Every command carries a deterministic command_id, and every step is marked on the
   record before it is sent, so a webhook delivered twice does nothing twice.
   ========================================================================== */
import { normPhone, okJson, deny, isAdmin, cors } from './lib.js';
import { rolesOf, cleanRoles } from './roles.js';
import { normEmail } from './auth.js';
import { stream } from './evlog.js';
import { keepCall } from './audit.js';
import { loadCfg, writeSetting } from './cfg.js';

export const REP_ROLES = ['sales', 'admin', 'client_comms'];
export const HOURS = { lead: [10 * 60, 20 * 60], client: [9 * 60, 21 * 60] };
export const DEFAULT_RETENTION_MONTHS = 12;
export const SIG_TOLERANCE_S = 300;
const TELNYX = 'https://api.telnyx.com/v2';
/* a leg is cut at 90 minutes so the mp3 stays inside what one Worker request can copy into R2 (MAX_REC_BYTES) */
export const MAX_CALL_S = 90 * 60;
export const MAX_REC_BYTES = 90 * 1024 * 1024;
const USD_ILS = 3.7;                      /* the same estimate the Shir rows use (index.js) */
const OUR_LINES = ['972555074446', '972555077733'];

const ERR_HE = {
  'sign-in-required': 'צריך להיכנס עם חשבון הגוגל שלך כדי לחייג.',
  'role': 'אין לך הרשאה לחיוג מוקלט.',
  'off': 'החיוג המוקלט כבוי.',
  'not-configured': 'החיוג המוקלט לא הוגדר עד הסוף.',
  'no-rep-phone': 'אין לך מספר נייד רשום במוקד. מנהל מוסיף אותו בעמוד המוקד.',
  'bad-phone': 'המספר לא תקין.',
  'own-number': 'אי אפשר לחייג למספר שלנו או למספר שלך.',
  'dnc': 'המספר ביקש שלא יתקשרו אליו.',
  'shabbat': 'לא מחייגים משישי 14:00 עד ראשון 06:00.',
  'hours-lead': 'ללידים מחייגים בין 10:00 ל-20:00.',
  'hours-client': 'ללקוחות מחייגים בין 09:00 ל-21:00.',
  'busy': 'יש לך שיחה פתוחה. לסיים אותה קודם.',
  'rate': 'יותר מדי חיוגים בשעה האחרונה.',
  'carrier-refused': 'הספק לא הוציא את השיחה.',
  'carrier-balance': 'הספק לא הוציא את השיחה: היתרה בטלניקס נגמרה.',
  'not-found': 'השיחה לא נמצאה.',
  'admin-only': 'רק מנהל יכול לעשות את זה.',
};

/* ── §1 pure ─────────────────────────────────────────────────────────────── */
const pj = v => { try { return JSON.parse(v); } catch { return null; } };
const b64 = s => btoa(unescape(encodeURIComponent(s)));
const unb64 = s => { try { return decodeURIComponent(escape(atob(String(s || '')))); } catch { return ''; } };
export const e164 = p => '+' + String(p || '').replace(/\D/g, '');
export const maskPhone = p => String(p || '').replace(/^972/, '0').replace(/^(\d{3})\d+(\d{2})$/, '$1•••••$2');
/* an Israeli number: mobile 05x, landline 0[23489], 07x */
export const ilNumber = p => /^972(5\d{8}|[23489]\d{7}|7\d{8})$/.test(String(p || ''));
export function ilClock(now = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(now)).map(x => [x.type, x.value]));
  return { weekday: p.weekday, min: Number(p.hour) * 60 + Number(p.minute) };
}
export function hoursOk(kind, now = Date.now()) {
  const [a, b] = HOURS[kind === 'client' ? 'client' : 'lead'];
  const { min } = ilClock(now);
  return min >= a && min < b;
}
export function newCallId(now = Date.now()) {
  const r = [...crypto.getRandomValues(new Uint8Array(6))].map(x => x.toString(16).padStart(2, '0')).join('');
  return 'rep_' + now.toString(36) + '_' + r;
}
export const callIdOk = id => /^rep_[a-z0-9]{6,12}_[0-9a-f]{12}$/.test(String(id || ''));
export const stateOf = (id, leg, extra = {}) => b64(JSON.stringify({ rc: id, leg, ...extra }));
export function readState(cs) { const j = pj(unb64(cs)); return j && callIdOk(j.rc) && (j.leg === 'r' || j.leg === 'c') ? j : null; }
export function retentionMonths(vals = {}) { const n = Number(vals.rep_calls_retention); return Number.isInteger(n) && n >= 1 && n <= 84 ? n : DEFAULT_RETENTION_MONTHS; }
const END_HE = { answered: 'שיחה', 'rep-no-answer': 'הנציג/ה לא ענה/תה', 'no-answer': 'לא ענה', busy: 'תפוס', 'carrier-refused': 'הספק דחה את השיחה', 'notice-failed': 'ההודעה על הקלטה לא הושמעה, השיחה נסגרה', cancelled: 'בוטלה', 'switched-off': 'החיוג המוקלט כובה, השיחה נסגרה', stale: 'נסגרה בלי סיום' };

/* ── §2 signature ────────────────────────────────────────────────────────── */
const bytes64 = s => { const bin = atob(String(s || '')); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
export async function verifyTelnyx(env, raw, sig, ts, now = Date.now()) {
  try {
    if (!env || !env.TELNYX_PUBLIC_KEY || !sig || !/^\d{9,11}$/.test(String(ts || ''))) return false;
    if (Math.abs(Math.floor(now / 1000) - Number(ts)) > SIG_TOLERANCE_S) return false;
    const pub = bytes64(env.TELNYX_PUBLIC_KEY), s = bytes64(sig);
    if (pub.length !== 32 || s.length !== 64) return false;
    const key = await crypto.subtle.importKey('raw', pub, { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'Ed25519' }, key, s, new TextEncoder().encode(`${ts}|${raw}`));
  } catch { return false; }
}

/* ── §3 storage ──────────────────────────────────────────────────────────── */
const getCall = async (env, id) => (callIdOk(id) ? pj(await env.RATE.get('repcall:' + id).catch(() => null)) : null);
async function putCall(env, c) {
  await env.RATE.put('repcall:' + c.id, JSON.stringify(c), { expirationTtl: 8 * 365 * 86400, metadata: { at: c.created, ended: c.ended_at || 0, rec: c.rec && c.rec.saved ? 1 : 0, purged: c.purged ? 1 : 0, to: c.to } });
}
export async function switchOn(env) {
  if (!env || !env.RATE) return false;
  const vals = await loadCfg(env, { fresh: true }).catch(() => ({}));
  return vals.rep_calls === 'on';
}
const missing = env => ['TELNYX_KEY', 'TELNYX_CC_APP_ID', 'REP_CALLS_FROM', 'REP_CALLS_NOTICE_URL', 'TELNYX_PUBLIC_KEY'].filter(k => !env[k]).concat(env.AUDIT_R2 ? [] : ['AUDIT_R2']);
/* the rep's own phone: the caller record that carries her Google e-mail (callers.js) */
export async function repPhoneOf(env, email) {
  const e = normEmail(email); if (!e || !env.RATE) return null;
  const page = await env.RATE.list({ prefix: 'caller:', limit: 1000 }).catch(() => null);
  for (const k of (page && page.keys) || []) {
    const rec = pj(await env.RATE.get(k.name).catch(() => null));
    const phone = k.name.slice('caller:'.length);
    if (rec && rec.active !== false && normEmail(rec.email) === e && /^9725\d{8}$/.test(phone)) return { phone, name: String(rec.name || '').slice(0, 40) };
  }
  return null;
}
/* 'client' only when the event's own record carries this phone; everything else is a lead (the narrower window) */
export async function kindOf(env, phone, ref, d = {}) {
  const tok = String((ref && ref.token) || '');
  if (/^[0-9a-f-]{36}$/.test(tok) && d.tokenRecord) {
    const rec = await d.tokenRecord(env, tok).catch(() => null);
    if (rec && normPhone(rec.phone) === phone) return 'client';
  }
  return 'lead';
}
export async function dncHit(env, phone) {
  return !!(await env.RATE.get('nocall:' + phone).catch(() => null)) || !!(await env.RATE.get('block:' + phone).catch(() => null));
}

/* ── §4 Telnyx ───────────────────────────────────────────────────────────── */
async function tx(env, path, body, method = 'POST') {
  const r = await fetch(TELNYX + path, { method, headers: { Authorization: 'Bearer ' + env.TELNYX_KEY, 'Content-Type': 'application/json' }, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}) }).catch(() => null);
  const j = r ? await r.json().catch(() => null) : null;
  const err = j && Array.isArray(j.errors) && j.errors[0] ? j.errors[0] : null;
  return { ok: !!(r && r.ok), status: r ? r.status : 0, data: (j && j.data) || null, code: err ? String(err.code || '') : '', detail: err ? String(err.detail || err.title || '').slice(0, 300) : '' };
}
const act = (env, ccid, name, body) => tx(env, `/calls/${encodeURIComponent(ccid)}/actions/${name}`, body);
const hangup = (env, ccid, id, tag) => (ccid ? act(env, ccid, 'hangup', { command_id: `${id}-h${tag}` }) : Promise.resolve({ ok: false }));
/* Telnyx keeps its own copy of every recording. Once ours is safely in R2 (and again on retention / delete-on-request) theirs is
   removed, so the retention setting is true for the audio wherever it sits. Found by the recorded leg: GET /recordings?filter[call_leg_id]. */
export async function dropTelnyxCopy(env, legId) {
  if (!env.TELNYX_KEY || !/^[0-9a-zA-Z-]{8,80}$/.test(String(legId || ''))) return false;
  const l = await tx(env, '/recordings?filter[call_leg_id]=' + encodeURIComponent(legId), null, 'GET');
  if (!l.ok || !Array.isArray(l.data)) return false;
  let all = true;
  for (const rec of l.data) { if (!rec || !rec.id) continue; const r = await tx(env, '/recordings/' + encodeURIComponent(rec.id), null, 'DELETE'); if (!r.ok && r.status !== 404) all = false; }
  return all;
}
/* a refusal that is about money: no credit, or the account is not allowed to place the call */
export const balanceRefusal = r => r.status === 402 || /insufficient|balance|funds|credit|payment/i.test(r.detail || '');

/* ── §5 the call: finishing it ───────────────────────────────────────────── */
async function finalize(env, c, d = {}) {
  if (c.logged) return c;
  c.logged = true; c.ended_at = c.ended_at || (d.now ? d.now() : Date.now());
  await putCall(env, c);                                   /* marked first: a second caller sees logged and stops */
  const dur = c.bridged_at ? Math.max(0, Math.round((c.ended_at - c.bridged_at) / 1000)) : 0;
  const reason = c.end_reason || (c.bridged_at ? 'answered' : 'cancelled');
  let transcript = '';
  /* the transcription hook: nothing in the stack transcribes audio today (Retell hands Shir's transcripts over ready-made).
     index.js may pass d.transcribe(env, call) → text; it is not wired, so rep rows carry no transcript yet. */
  if (d.transcribe && c.rec && c.rec.saved) { try { transcript = String(await d.transcribe(env, c) || '').slice(0, 20000); } catch {} }
  const who = c.ref.name || maskPhone(c.to);
  /* no `token` on the row, on purpose: everything that reads calls BY EVENT (the client board's calls, the answers log, the guest card,
     the calls add-on counters) is about Shir's guest calls. The client's event stays reachable as data.ref_token. */
  await stream(env, { kind: 'call', area: c.rep.name, ok: reason === 'answered', phone: c.to,
    action: `📞 ${c.rep.name} → ${who}${dur ? ' · ' + dur + ' שנ׳' : ''} · ${END_HE[reason] || reason}${c.rec && c.rec.saved ? '' : c.bridged_at ? ' · בלי הקלטה' : ''}`,
    detail: transcript.slice(0, 2000),
    data: { call_id: c.id, agent: c.rep.name, kind: 'rep', rep_email: c.rep.email, customer_kind: c.kind, guest_name: c.ref.name || '', event_name: c.ref.event || '',
      ref_type: c.ref.type || '', ref_id: c.ref.id || '', ref_token: c.ref.token || '', duration_s: dur, answer: END_HE[reason] || reason, outcome: '', disconnection: reason === 'answered' ? '' : 'rep:' + reason,
      recording: c.rec && c.rec.saved ? '/rec/' + c.id : '', recording_name: (c.rec && c.rec.name) || '', cost_usd: c.cost_usd == null ? null : c.cost_usd, started_at: new Date(c.created).toISOString() },
    cost: c.cost_usd ? Math.round(c.cost_usd * USD_ILS * 100) / 100 : 0 }).catch(() => {});
  await env.RATE.delete('repopen:' + c.id).catch(() => {});
  const busy = await env.RATE.get('repbusy:' + c.rep.email).catch(() => null);
  if (busy === c.id) await env.RATE.delete('repbusy:' + c.rep.email).catch(() => {});
  return c;
}
/* the call ended on our side: close whatever leg is still up, then log now (no recording coming) or wait for the file */
async function endCall(env, c, reason, d, now) {
  if (!c.ended_at) { c.ended_at = now; c.end_reason = c.end_reason || reason; }
  c.state = 'ended';
  await putCall(env, c);
  if (c.rep_ccid && !c.rep_down) await hangup(env, c.rep_ccid, c.id, 'r');
  if (c.cust_ccid && !c.cust_down) await hangup(env, c.cust_ccid, c.id, 'c');
  if (!(c.rec && c.rec.started) || (c.rec && (c.rec.saved || c.rec.failed))) await finalize(env, c, d);
  return c;
}

/* ── §6 the webhook ──────────────────────────────────────────────────────── */
export async function handleEvent(env, ev, d = {}) {
  const now = d.now ? d.now() : Date.now();
  const type = String(ev.event_type || ''), p = ev.payload || {};
  const st = readState(p.client_state);
  if (!st) return { ignored: 'not-a-rep-call' };
  const c = await getCall(env, st.rc);
  if (!c) return { ignored: 'unknown-call' };
  c.steps = c.steps || {};
  const leg = st.leg;

  /* an answer that arrives after the call was closed (the other side gave up, the page pressed "סיום"): that leg is hung up, not left open */
  if (type === 'call.answered' && c.ended_at) { await hangup(env, p.call_control_id || (leg === 'r' ? c.rep_ccid : c.cust_ccid), c.id, leg + 'late'); return { did: 'late-answer-closed' }; }
  if (type === 'call.answered' && leg === 'r') {
    if (c.steps.dial_cust) return { dup: true };
    /* the switch is read again before the customer is dialled: turned off while her phone rang = the call stops here */
    if (!(await switchOn(env))) { c.rep_ccid = c.rep_ccid || p.call_control_id; await endCall(env, c, 'switched-off', d, now); return { did: 'switched-off' }; }
    c.steps.dial_cust = now; c.rep_answered_at = now; c.state = 'ringing_customer'; c.rep_ccid = c.rep_ccid || p.call_control_id;
    await putCall(env, c);
    const r = await tx(env, '/calls', { connection_id: env.TELNYX_CC_APP_ID, to: e164(c.to), from: c.from, link_to: c.rep_ccid, timeout_secs: 30, time_limit_secs: MAX_CALL_S,
      client_state: stateOf(c.id, 'c'), command_id: c.id + '-dc', ...(env.REP_CALLS_WEBHOOK_URL ? { webhook_url: env.REP_CALLS_WEBHOOK_URL } : {}) });
    if (!r.ok || !r.data || !r.data.call_control_id) {
      c.carrier = { status: r.status, code: r.code, detail: r.detail };
      await refusedAlert(env, c, r, d);
      await endCall(env, c, 'carrier-refused', d, now);
      return { did: 'customer-dial-refused' };
    }
    c.cust_ccid = r.data.call_control_id; await putCall(env, c);
    return { did: 'dial-customer' };
  }
  if (type === 'call.answered' && leg === 'c') {
    if (c.steps.notice) return { dup: true };
    c.steps.notice = now; c.cust_answered_at = now; c.state = 'notice'; c.cust_ccid = c.cust_ccid || p.call_control_id;
    await putCall(env, c);
    const r = await act(env, c.cust_ccid, 'playback_start', { audio_url: env.REP_CALLS_NOTICE_URL, client_state: stateOf(c.id, 'c', { n: 1 }), command_id: c.id + '-n' });
    if (!r.ok) { await endCall(env, c, 'notice-failed', d, now); return { did: 'notice-failed' }; }
    return { did: 'notice' };
  }
  if (type === 'call.playback.ended' && leg === 'c' && st.n) {
    if (c.ended_at || c.steps.bridge) return { dup: true };
    const status = String(p.status || 'completed');
    if (status === 'call_hangup') return { did: 'wait-hangup' };
    if (status !== 'completed') { await endCall(env, c, 'notice-failed', d, now); return { did: 'notice-failed' }; }
    c.steps.bridge = now; c.notice_played_at = now; await putCall(env, c);
    const r = await act(env, c.rep_ccid, 'bridge', { call_control_id: c.cust_ccid, client_state: stateOf(c.id, 'r'), command_id: c.id + '-b' });
    if (!r.ok) { await endCall(env, c, 'carrier-refused', d, now); return { did: 'bridge-failed' }; }
    return { did: 'bridge' };
  }
  if (type === 'call.bridged' && leg === 'r') {
    if (c.ended_at || c.steps.record) return { dup: true };
    /* never before the notice: a bridge we did not ask for (no notice step) is not recorded */
    if (!c.steps.bridge || !c.notice_played_at) return { ignored: 'bridged-without-notice' };
    c.steps.record = now; c.bridged_at = now; c.state = 'bridged'; c.rec = { started: now };
    await putCall(env, c);
    const r = await act(env, c.rep_ccid, 'record_start', { format: 'mp3', channels: 'dual', client_state: stateOf(c.id, 'r'), command_id: c.id + '-rec' });
    if (!r.ok) {
      c.rec = { failed: 'record_start ' + r.status, started: 0 }; await putCall(env, c);
      if (d.slackPost) await d.slackPost(env, `📞 *שיחת נציג/ה בלי הקלטה* · ${c.rep.name} → ${maskPhone(c.to)} · טלניקס סירב להקליט (${r.status} ${r.detail})`, { key: 'repcall_norec', sev: 'P1' }).catch(() => {});
    }
    return { did: r.ok ? 'record' : 'record-failed' };
  }
  if (type === 'call.hangup') {
    const cause = String(p.hangup_cause || ''), sip = String(p.sip_hangup_cause || '');
    if (leg === 'r') { if (c.rep_down) return { dup: true }; c.rep_down = now; } else { if (c.cust_down) return { dup: true }; c.cust_down = now; }
    let reason = 'answered';
    if (!c.bridged_at) {
      if (leg === 'r' && !c.rep_answered_at) reason = /timeout|no_answer|user_busy|call_rejected/.test(cause) ? 'rep-no-answer' : 'cancelled';
      else if (leg === 'c' && !c.cust_answered_at) reason = cause === 'user_busy' ? 'busy' : /timeout|no_answer|originator_cancel/.test(cause) ? 'no-answer' : (cause === 'call_rejected' || /^(402|403|503)$/.test(sip)) ? 'carrier-refused' : 'no-answer';
      else reason = c.end_reason || 'cancelled';
    }
    if (reason === 'carrier-refused') { c.carrier = { cause, sip }; await refusedAlert(env, c, { status: Number(sip) || 0, detail: cause }, d); }
    await endCall(env, c, reason, d, now);
    return { did: 'hangup', reason: c.end_reason };
  }
  if (type === 'call.recording.saved') {
    if (c.rec && (c.rec.saved || c.rec.failed)) return { dup: true };
    const url = (p.recording_urls && (p.recording_urls.mp3 || p.recording_urls.wav)) || (p.public_recording_urls && (p.public_recording_urls.mp3 || p.public_recording_urls.wav)) || '';
    const started = Date.parse(p.recording_started_at || '') || c.bridged_at || c.created;
    const ended = Date.parse(p.recording_ended_at || '') || c.ended_at || now;
    const kept = url ? await keepCall(env, { call_id: c.id, to_number: e164(c.to), start_timestamp: started, end_timestamp: ended, duration_ms: Math.max(0, ended - started), recording_url: url, transcript: '',
      disconnection_reason: c.end_reason || '' }, { agent: c.rep.name, token: c.ref.token || '', event_name: c.ref.event || '', outcome: '', max_bytes: MAX_REC_BYTES }).catch(() => null) : null;
    c.rec = c.rec || {};
    c.rec.leg = String(p.call_leg_id || '');
    if (kept && kept.has_recording) {
      c.rec.saved = now; c.rec.bytes = kept.bytes; c.rec.name = kept.name; c.rec.channels = String(p.channels || '');
      c.rec.telnyx_deleted = await dropTelnyxCopy(env, c.rec.leg).catch(() => false);   /* only after OUR copy exists */
    }
    else {
      /* the file did not land in our archive (too big, the 10-minute link died, R2 refused): say so, loudly, and keep what Telnyx told us */
      c.rec.failed = url ? 'copy-failed' : 'no-url'; c.rec.telnyx = { leg: String(p.call_leg_id || ''), session: String(p.call_session_id || ''), at: p.recording_started_at || '' };
      if (d.slackPost) await d.slackPost(env, `📞 *הקלטת שיחת נציג/ה לא נשמרה אצלנו* · ${c.rep.name} → ${maskPhone(c.to)} · ${c.id} · הקובץ עדיין בטלניקס (Recordings), להוריד משם ידנית`, { key: 'repcall_reclost:' + c.id, sev: 'P1' }).catch(() => {});
    }
    await putCall(env, c);
    if (c.ended_at) await finalize(env, c, d);
    return { did: c.rec.saved ? 'recording-saved' : 'recording-failed' };
  }
  if (type === 'call.cost') {
    c.cost_legs = c.cost_legs || {};
    if (c.cost_legs[leg] != null) return { dup: true };
    const n = Number(p.total_cost);
    if (String(p.status || 'success') !== 'success' || !Number.isFinite(n)) return { ignored: 'no-cost' };
    c.cost_legs[leg] = n; c.cost_usd = Math.round(Object.values(c.cost_legs).reduce((a, b) => a + b, 0) * 1e5) / 1e5;
    await putCall(env, c);
    return { did: 'cost' };
  }
  return { ignored: type };
}
async function refusedAlert(env, c, r, d) {
  if (!d.slackPost) return;
  const money = balanceRefusal(r);
  await d.slackPost(env, `📞 *חיוג מוקלט של נציג/ה נדחה אצל טלניקס* · ${c.rep.name}${money ? ' · נראה שהיתרה נגמרה' : ''} · ${r.status || ''} ${r.detail || ''}`.trim(),
    { key: 'repcall_refused', sev: 'P1', action: 'לבדוק יתרה בטלניקס: portal.telnyx.com → Billing' }).catch(() => {});
}

export async function handleTelnyxVoice(request, env, origin, d = {}) {
  if (!env.TELNYX_PUBLIC_KEY) return deny(503, 'no-public-key', origin);
  const raw = await request.text();
  const now = d.now ? d.now() : Date.now();
  if (!(await verifyTelnyx(env, raw, request.headers.get('telnyx-signature-ed25519') || '', request.headers.get('telnyx-timestamp') || '', now))) return deny(401, 'bad-signature', origin);
  const j = pj(raw); const ev = j && j.data;
  if (!ev || !ev.event_type) return deny(400, 'bad-json', origin);
  if (!env.RATE) return deny(503, 'kv-not-bound', origin);
  const evId = String(ev.id || '').slice(0, 80);
  if (evId && await env.RATE.get('repevt:' + evId).catch(() => null)) return okJson({ ok: true, dup: true }, origin);
  let out; try { out = await handleEvent(env, ev, d); } catch (e) { return deny(500, 'handler-failed', origin); }   /* 500 → Telnyx delivers it again */
  if (evId) await env.RATE.put('repevt:' + evId, '1', { expirationTtl: 2 * 86400 }).catch(() => {});
  return okJson({ ok: true, ...out }, origin);
}

/* ── §7 the API: POST /api/rep-call ──────────────────────────────────────── */
const jres = (origin, o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', ...cors(origin) } });
const refuse = (origin, status, error, extra = {}) => jres(origin, { ok: false, error, he: ERR_HE[error] || 'החיוג לא יצא.', ...extra }, status);
const publicCall = c => ({ id: c.id, state: c.state, to: maskPhone(c.to), name: c.ref.name || '', kind: c.kind, created: c.created, bridged_at: c.bridged_at || 0, ended_at: c.ended_at || 0,
  end_reason: c.end_reason || '', end_he: c.end_reason ? END_HE[c.end_reason] || c.end_reason : '', recorded: !!(c.rec && c.rec.saved), recording_failed: !!(c.rec && c.rec.failed) });

async function person(request, env, d) {
  const email = normEmail(request.headers.get('x-ishur-user') || '');
  if (!email) return null;
  const roles = cleanRoles(await rolesOf(env, email));
  const u = d.getUser ? await d.getUser(env, email).catch(() => null) : null;
  return { email, roles, allowed: roles.some(r => REP_ROLES.includes(r)), admin: roles.includes('admin'), name: String((u && u.name) || email.split('@')[0]).slice(0, 40) };
}

export async function handleRepCall(request, env, origin, d = {}) {
  let b = {}; try { b = await request.json(); } catch { return deny(400, 'bad-json', origin); }
  if (!isAdmin(env, b.admin_key || request.headers.get('x-admin-key') || '')) return deny(403, 'bad-admin-key', origin);
  if (!env.RATE) return deny(503, 'kv-not-bound', origin);
  const now = d.now ? d.now() : Date.now();
  const me = await person(request, env, d);
  const action = String(b.action || 'status');
  const shabbat = d.shabbatHold ? !!d.shabbatHold(now) : true;      /* no Shabbat check wired = nothing dials */

  if (action === 'status') {
    if (!me) return jres(origin, { ok: true, can_dial: false, reason: 'sign-in-required' });
    if (!me.allowed) return jres(origin, { ok: true, can_dial: false, reason: 'role' });
    const vals = await loadCfg(env, { fresh: true }).catch(() => ({}));
    const enabled = vals.rep_calls === 'on', miss = missing(env), rep = await repPhoneOf(env, me.email);
    const busyId = await env.RATE.get('repbusy:' + me.email).catch(() => null);
    if (busyId) await sweepOpen(env, d, now).catch(() => {});   /* only when she has a call that may be stuck: no KV list on an ordinary page load */
    const live = busyId ? await getCall(env, busyId) : null;
    const reason = !enabled ? 'off' : miss.length ? 'not-configured' : !rep ? 'no-rep-phone' : '';
    return jres(origin, { ok: true, can_dial: !reason, reason, he: reason ? ERR_HE[reason] : '', enabled, configured: !miss.length, ...(me.admin ? { missing: miss } : {}), admin: me.admin,
      my_phone: rep ? maskPhone(rep.phone) : '', shabbat, open_now: { lead: !shabbat && hoursOk('lead', now), client: !shabbat && hoursOk('client', now) },
      retention_months: retentionMonths(vals), live: live && !live.logged ? publicCall(live) : null });
  }
  if (!me) return refuse(origin, 401, 'sign-in-required');
  if (!me.allowed) return refuse(origin, 403, 'role');

  if (action === 'dial') {
    if (!(await switchOn(env))) return refuse(origin, 503, 'off');
    const miss = missing(env); if (miss.length) return refuse(origin, 503, 'not-configured', me.admin ? { missing: miss } : {});
    const rep = await repPhoneOf(env, me.email); if (!rep) return refuse(origin, 409, 'no-rep-phone');
    const to = normPhone(b.phone); if (!ilNumber(to)) return refuse(origin, 400, 'bad-phone');
    if (to === rep.phone || OUR_LINES.includes(to) || to === normPhone(env.REP_CALLS_FROM)) return refuse(origin, 400, 'own-number');
    if (await dncHit(env, to)) return refuse(origin, 423, 'dnc');
    if (shabbat) return refuse(origin, 422, 'shabbat');
    const ref0 = b.ref && typeof b.ref === 'object' ? b.ref : {};
    const kind = await kindOf(env, to, ref0, d);
    if (!hoursOk(kind, now)) return refuse(origin, 422, 'hours-' + kind);
    const busyId = await env.RATE.get('repbusy:' + me.email).catch(() => null);
    if (busyId) { const live = await getCall(env, busyId); if (live && !live.ended_at && now - live.created < 3 * 3600e3) return refuse(origin, 409, 'busy', { call: publicCall(live) }); }
    const hourKey = `reprate:${me.email}:${Math.floor(now / 3600e3)}`; const used = Number(await env.RATE.get(hourKey).catch(() => 0)) || 0;
    if (used >= 40) return refuse(origin, 429, 'rate');

    const clean = (v, n) => String(v == null ? '' : v).replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, n);
    const c = { id: newCallId(now), v: 1, state: 'ringing_rep', created: now, from: e164(normPhone(env.REP_CALLS_FROM)), to, kind,
      rep: { email: me.email, name: me.name || rep.name, phone: rep.phone },
      ref: { type: /^(lead|client|guest)$/.test(String(ref0.type)) ? ref0.type : kind, id: clean(ref0.id, 60), token: kind === 'client' ? String(ref0.token) : '', name: clean(ref0.name, 60), event: clean(ref0.event, 80) }, steps: {} };
    await putCall(env, c);
    const r = await tx(env, '/calls', { connection_id: env.TELNYX_CC_APP_ID, to: e164(rep.phone), from: c.from, timeout_secs: 25, time_limit_secs: MAX_CALL_S,
      client_state: stateOf(c.id, 'r'), command_id: c.id + '-dr', ...(env.REP_CALLS_WEBHOOK_URL ? { webhook_url: env.REP_CALLS_WEBHOOK_URL } : {}) });
    if (!r.ok || !r.data || !r.data.call_control_id) {
      /* refused at the carrier (an empty balance is the one seen in production, 24/11): nothing rang, nothing counts as a try */
      const money = balanceRefusal(r);
      c.state = 'ended'; c.ended_at = now; c.end_reason = 'carrier-refused'; c.carrier = { status: r.status, code: r.code, detail: r.detail }; c.logged = true;
      await putCall(env, c);
      await refusedAlert(env, c, r, d);
      if (d.logEvent) await d.logEvent(env, { area: 'חיוג נציגים', action: `${me.name}: החיוג נדחה אצל הספק`, ok: false, phone: to, detail: `${r.status} ${r.code} ${r.detail}`.trim() }).catch(() => {});
      return refuse(origin, 502, money ? 'carrier-balance' : 'carrier-refused', { id: c.id });
    }
    c.rep_ccid = r.data.call_control_id;
    await putCall(env, c);
    await env.RATE.put('repopen:' + c.id, '1', { expirationTtl: 7 * 86400 }).catch(() => {});
    await env.RATE.put('repbusy:' + me.email, c.id, { expirationTtl: 2 * 3600 }).catch(() => {});
    await env.RATE.put(hourKey, String(used + 1), { expirationTtl: 2 * 3600 }).catch(() => {});
    if (d.logEvent) await d.logEvent(env, { area: 'חיוג נציגים', action: `${me.name} חייג/ה ${kind === 'client' ? 'ללקוח' : 'לליד'} (שיחה מוקלטת)`, ok: true, phone: to, token: c.ref.token, detail: `${c.id} · ${me.email} · מצלצל ל-${maskPhone(rep.phone)}` }).catch(() => {});
    return jres(origin, { ok: true, call: publicCall(c), he: `מצלצל אליך עכשיו (${maskPhone(rep.phone)}). לענות, ואז ${c.ref.name || 'הלקוח'} מצלצל. השיחה מוקלטת.` });
  }
  if (action === 'get' || action === 'hangup') {
    const c = await getCall(env, String(b.id || ''));
    if (!c || (c.rep.email !== me.email && !me.admin)) return refuse(origin, 404, 'not-found');
    if (action === 'hangup' && !c.ended_at) { await endCall(env, c, c.bridged_at ? 'answered' : 'cancelled', d, now); }
    return jres(origin, { ok: true, call: publicCall(c) });
  }
  /* everything below changes what is kept or whether anything dials: the admin role only */
  if (!me.admin) return refuse(origin, 403, 'admin-only');
  if (action === 'switch') {
    const on = b.on === true || b.on === 'on';
    const w = await writeSetting(env, 'rep_calls', '', on ? 'on' : 'off', { who: me.email, reason: clean40(b.reason), now });
    if (d.logEvent) await d.logEvent(env, { area: 'חיוג נציגים', action: `חיוג מוקלט ${on ? 'הופעל' : 'כובה'} · ${me.name}`, ok: true, review: true, detail: `${w.before} → ${w.after}` }).catch(() => {});
    if (d.slackPost) await d.slackPost(env, `🎛️ *חיוג מוקלט לנציגות* ${on ? 'הופעל' : 'כובה'} · ${me.name}`, { oneoff: true }).catch(() => {});
    return jres(origin, { ok: true, enabled: on });
  }
  if (action === 'retention') {
    const n = Number(b.months); if (!Number.isInteger(n) || n < 1 || n > 84) return refuse(origin, 400, 'bad-months', { he: 'מספר חודשים בין 1 ל-84.' });
    const w = await writeSetting(env, 'rep_calls_retention', '', n, { who: me.email, reason: clean40(b.reason), now });
    if (d.logEvent) await d.logEvent(env, { area: 'חיוג נציגים', action: `שמירת הקלטות נציגים: ${w.before} → ${n} חודשים · ${me.name}`, ok: true, review: true }).catch(() => {});
    return jres(origin, { ok: true, retention_months: n });
  }
  if (action === 'delete') {
    /* delete on request: one call by id, or every rep call with a customer's number */
    const ids = [];
    if (callIdOk(b.id)) ids.push(String(b.id));
    const phone = normPhone(b.phone || '');
    if (!ids.length && ilNumber(phone)) for (const k of await listCalls(env)) if (k.metadata && k.metadata.to === phone && !k.metadata.purged) ids.push(k.name.slice('repcall:'.length));
    if (!ids.length) return refuse(origin, 404, 'not-found');
    const out = [];
    for (const id of ids.slice(0, 200)) out.push({ id, ...(await purge(env, id, 'request:' + me.email, now)) });
    if (d.logEvent) await d.logEvent(env, { area: 'חיוג נציגים', action: `הקלטות שיחת נציג/ה נמחקו לפי בקשה · ${me.name}`, ok: true, review: true, phone: phone || '', detail: `${out.filter(x => x.purged).length} שיחות · ${clean40(b.reason)}` }).catch(() => {});
    return jres(origin, { ok: true, deleted: out.filter(x => x.purged).length, results: out });
  }
  return deny(400, 'unknown-action', origin);
}
const clean40 = v => String(v == null ? '' : v).replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 200);

/* ── §8 retention, delete, the sweep ─────────────────────────────────────── */
async function listCalls(env, prefix = 'repcall:') {
  const out = []; let cursor;
  for (let i = 0; i < 20; i++) {
    const page = await env.RATE.list({ prefix, limit: 1000, cursor }).catch(() => null);
    if (!page) break; out.push(...(page.keys || []));
    if (page.list_complete || !page.cursor) break; cursor = page.cursor;
  }
  return out;
}
/* removes the audio and the kept details of ONE rep call. Only ids of our own shape that have a repcall: record:
   Shir's and Noa's recordings share rec/ and are never touched from here. */
export async function purge(env, id, why, now = Date.now()) {
  const c = await getCall(env, id);
  if (!c) return { purged: false, error: 'not-a-rep-call' };
  if (env.AUDIT_R2) { await env.AUDIT_R2.delete('rec/' + id).catch(() => {}); await env.AUDIT_R2.delete('rec-info/' + id + '.json').catch(() => {}); }
  await env.RATE.delete('rec:' + id).catch(() => {});
  await env.RATE.delete('recmeta:' + id).catch(() => {});
  if (c.rec && c.rec.leg && !c.rec.telnyx_deleted) c.rec.telnyx_deleted = await dropTelnyxCopy(env, c.rec.leg).catch(() => false);
  c.purged = { at: now, why: String(why || '').slice(0, 80) }; if (c.rec) c.rec.saved = 0;
  await putCall(env, c);
  return { purged: true };
}
/* calls that never reached the log: the recording event did not arrive (15 minutes after the hangup), or no hangup at all (3 hours) */
export async function sweepOpen(env, d = {}, now = Date.now()) {
  let n = 0;
  for (const k of await listCalls(env, 'repopen:')) {
    const c = await getCall(env, k.name.slice('repopen:'.length));
    if (!c || c.logged) { await env.RATE.delete(k.name).catch(() => {}); continue; }
    if (c.ended_at && now - c.ended_at > 15 * 60e3) { if (c.rec && c.rec.started && !c.rec.saved) c.rec.failed = c.rec.failed || 'no-recording-event'; await finalize(env, c, d); n++; }
    else if (!c.ended_at && now - c.created > 3 * 3600e3) { await endCall(env, c, 'stale', d, now); if (!c.logged) { c.rec = { ...(c.rec || {}), failed: 'stale' }; await finalize(env, c, d); } n++; }
  }
  return n;
}
/* once a day (the 04:00 UTC cron): close what is stuck, then drop recordings older than the retention setting */
export async function repCallsDaily(env, d = {}, now = Date.now()) {
  if (!env || !env.RATE) return { ok: false };
  const closed = await sweepOpen(env, d, now).catch(() => 0);
  const vals = await loadCfg(env, { fresh: true }).catch(() => ({}));
  const months = retentionMonths(vals), cut = new Date(now); cut.setUTCMonth(cut.getUTCMonth() - months);
  let purged = 0;
  for (const k of await listCalls(env)) {
    const m = k.metadata || {};
    if (!m.rec || m.purged || !m.at || m.at > cut.getTime()) continue;
    const r = await purge(env, k.name.slice('repcall:'.length), 'retention:' + months + 'm', now); if (r.purged) purged++;
  }
  if (purged && d.logEvent) await d.logEvent(env, { area: 'חיוג נציגים', action: `הקלטות נציגים ישנות מ-${months} חודשים נמחקו`, ok: true, detail: `${purged} שיחות` }).catch(() => {});
  return { ok: true, closed, purged, months };
}
