/* ============================================================================
   ishur.io · rep-calls.js · recorded outbound calls of the human reps (28/11/2026; provider interface 29/11)
   ----------------------------------------------------------------------------
   Richard: "הקלטת שיחות יוצאות שלנו - של הנציגות - שאוכל להקליט ולשמור את זה כמו שצריך".
   A call dialled from the rep's own phone never passes through us, so it cannot be
   recorded. This is the route that can: click-to-call through a telephony provider.

     rep presses "חיוג מוקלט"  →  POST /api/rep-call {action:'dial'}
       1. the provider rings the REP's own mobile (the number on her caller:<phone> record)
       2. she answers           → the provider rings the customer, caller id = REP_CALLS_FROM;
                                  the rep hears ringback meanwhile
       3. the customer answers  → the two are connected at once, and the recording starts
                                  (both sides, one file)
       4. either side hangs up  → the other leg is closed
       5. the recording is ready → copied into OUR archive (audit.keepCall: R2 rec/<id>, the
                                  same archive as Shir's calls), the provider's copy is removed,
                                  and ONE row is written to the calls log (agent = the rep's
                                  name, kind 'rep' → "נציג/ה")

   THE CARRIER is behind a small interface (rep-provider-telnyx.js describes it and is the
   first implementation). This file never names a carrier's API: it dials, records, hangs up
   and reads events through PROVIDERS[<id>]. REP_CALLS_PROVIDER picks one (default 'telnyx');
   a call record remembers its provider, so a call in flight finishes where it started.
   Webhooks: POST /api/rep-voice/<provider>  (and /api/telnyx-voice, the first address).

   THE NOTICE ("השיחה מוקלטת") is OPTIONAL, default OFF (cfg:rep_calls_notice, Richard 29/11:
   no friction for the customer). Israeli law lets a party to a call record it, and the rep is
   that party — so instead, every rep confirms ONCE, on record, that she knows her calls
   through the system are recorded and kept (repack:<email> = {at, name, text}); without it
   she cannot dial. With the notice on AND a file configured (REP_CALLS_NOTICE_URL) it is
   played to the customer right after the connection; a missing file or a refused playback
   never stops or un-records a call.

   Guards on a dial, in this order — every one answers in Hebrew and dials nothing:
     · a signed-in person (x-ishur-user, set only by authGate) with the role sales /
       admin / client_comms (roles.js)
     · the switch cfg:rep_calls is "on" (default OFF; read fresh, and again before the customer leg)
     · everything configured (caller id, R2, and what the provider itself needs)
     · the rep has her own phone on file: caller:<phone> with her Google e-mail (the
       מוקד page, team.html). The phone is NEVER taken from the request.
     · she confirmed the recording statement (above)
     · the customer number is an Israeli number, not one of ours, not the rep's own
     · do-not-call: nocall:<phone> / block:<phone> (the same keys Shir's dialer honours)
     · never Friday 14:00 → Sunday 06:00 (shabbatHold, injected from index.js)
     · hours, Israel time: leads 10:00–20:00, clients 09:00–21:00. "Client" is decided
       HERE (the event token's own record carries this phone), never by the page.
     · one live call per rep, 40 dials per rep per hour

   KV  repcall:<id>      the call record (metadata {ended, rec} for the retention sweep)
       repleg:<provider>:<leg id> → {id, leg}   for providers that do not echo our state (TTL 1 day)
       repopen:<id>      '1' while the call is not written to the log yet
       repbusy:<email>   the rep's live call id (TTL 2 h)
       repack:<email>    the rep's recording acknowledgement
       repevt:<provider>:<event id>   a webhook that was already handled (TTL 2 days)
   R2  rec/<id>, rec-info/<id>.json   (audit.keepCall)

   Every step is marked on the record before its command is sent, so a webhook delivered
   twice does nothing twice.
   ========================================================================== */
import { normPhone, okJson, deny, isAdmin, cors } from './lib.js';
import { rolesOf, cleanRoles } from './roles.js';
import { normEmail } from './auth.js';
import { stream } from './evlog.js';
import { keepCall } from './audit.js';
import { loadCfg, writeSetting } from './cfg.js';
import { telnyx } from './rep-provider-telnyx.js';
import { addTalk, addStat } from './cc.js';

/* the carriers. One more = one more file with the same interface (see rep-provider-telnyx.js) and one line here. */
export const PROVIDERS = { telnyx };
const providerOf = (env, d, id) => { const all = { ...PROVIDERS, ...((d && d.providers) || {}) }; return all[String(id || env.REP_CALLS_PROVIDER || 'telnyx')] || null; };
export const ACK_TEXT = 'ידוע לי שהשיחות שאני מבצע/ת דרך המערכת מוקלטות ונשמרות';
export const ACK_VERSION = 1;

export const REP_ROLES = ['sales', 'admin', 'client_comms'];
export const HOURS = { lead: [10 * 60, 20 * 60], client: [9 * 60, 21 * 60] };
export const DEFAULT_RETENTION_MONTHS = 12;
/* the provider cuts a leg at 90 minutes (MAX_CALL_S there), so the file stays inside what one Worker request can copy into R2 */
export const MAX_REC_BYTES = 90 * 1024 * 1024;
import { BAKED_USD } from './fx.js';
/* 22/12: the ₪ written on the row is still the USD at the old flat rate (so every stored row has one meaning); the row also keeps the
   USD itself (data.cost_usd), and every screen prices that USD by the Bank of Israel rate of the call's day (calls-log rowFromAudit). */
const USD_ILS = BAKED_USD;
const OUR_LINES = ['972555074446', '972555077733'];

const ERR_HE = {
  'sign-in-required': 'צריך להיכנס עם חשבון הגוגל שלך כדי לחייג.',
  'role': 'אין לך הרשאה לחיוג מוקלט.',
  'off': 'החיוג המוקלט כבוי.',
  'not-configured': 'החיוג המוקלט לא הוגדר עד הסוף.',
  'no-rep-phone': 'אין לך מספר נייד רשום במוקד. מנהל מוסיף אותו בעמוד המוקד.',
  'ack-required': 'לפני החיוג הראשון צריך לאשר פעם אחת שידוע לך שהשיחות מוקלטות.',
  'bad-phone': 'המספר לא תקין.',
  'own-number': 'אי אפשר לחייג למספר שלנו או למספר שלך.',
  'dnc': 'המספר ביקש שלא יתקשרו אליו.',
  'shabbat': 'לא מחייגים משישי 14:00 עד ראשון 06:00.',
  'hours-lead': 'ללידים מחייגים בין 10:00 ל-20:00.',
  'hours-client': 'ללקוחות מחייגים בין 09:00 ל-21:00.',
  'busy': 'יש לך שיחה פתוחה. לסיים אותה קודם.',
  'rate': 'יותר מדי חיוגים בשעה האחרונה.',
  'carrier-refused': 'הספק לא הוציא את השיחה.',
  'carrier-balance': 'הספק לא הוציא את השיחה: היתרה אצל ספק הטלפוניה נגמרה.',
  'not-found': 'השיחה לא נמצאה.',
  'admin-only': 'רק מנהל יכול לעשות את זה.',
};

/* ── §1 pure ─────────────────────────────────────────────────────────────── */
const pj = v => { try { return JSON.parse(v); } catch { return null; } };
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
export function retentionMonths(vals = {}) { const n = Number(vals.rep_calls_retention); return Number.isInteger(n) && n >= 1 && n <= 84 ? n : DEFAULT_RETENTION_MONTHS; }
const END_HE = { answered: 'שיחה', 'rep-no-answer': 'הנציג/ה לא ענה/תה', 'no-answer': 'לא ענה', busy: 'תפוס', 'carrier-refused': 'הספק דחה את השיחה', cancelled: 'בוטלה', 'switched-off': 'החיוג המוקלט כובה, השיחה נסגרה', stale: 'נסגרה בלי סיום' };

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
/* the notice file is NOT in this list: a call never waits for it */
const missing = (env, d) => { const p = providerOf(env, d); return (p ? p.missing(env) : ['REP_CALLS_PROVIDER']).concat(env.REP_CALLS_FROM ? [] : ['REP_CALLS_FROM'], env.AUDIT_R2 ? [] : ['AUDIT_R2']); };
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

/* ── §4 the provider, as the core uses it ───────────────────────────────── */
const provOf = (env, c, d) => providerOf(env, d, c.provider);
const hangup = (env, c, d, leg, tag) => { const p = provOf(env, c, d); return leg && p ? p.hangup(env, { id: c.id, leg, tag }).catch(() => ({ ok: false })) : Promise.resolve({ ok: false }); };
const mapLeg = (env, c, leg, which) => (leg ? env.RATE.put(`repleg:${c.provider}:${leg}`, JSON.stringify({ id: c.id, leg: which }), { expirationTtl: 86400 }).catch(() => {}) : Promise.resolve());
async function dropProviderCopy(env, c, d) { const p = provOf(env, c, d); if (!p || !c.rec || !c.rec.ref) return false; return !!(await p.dropRecording(env, c.rec.ref).catch(() => false)); }
export async function noticeOn(env) { const vals = await loadCfg(env, { fresh: true }).catch(() => ({})); return vals.rep_calls_notice === 'on' && !!env.REP_CALLS_NOTICE_URL; }
export async function ackOf(env, email) { return pj(await env.RATE.get('repack:' + normEmail(email)).catch(() => null)); }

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
      recording: c.rec && c.rec.saved ? '/rec/' + c.id : '', recording_name: (c.rec && c.rec.name) || '', provider: c.provider, cost_usd: c.cost_usd == null ? null : c.cost_usd, cost_ils: c.cost_ils == null ? null : c.cost_ils, notice: c.notice || 'off', started_at: new Date(c.created).toISOString() },
    cost: c.cost_ils || 0 }).catch(() => {});
  if (dur && c.rep.phone) await addTalk(env, c.rep.phone, dur, c.ended_at).catch(() => {});   /* 24/12: the agent's talk clock (cc.js) */
  /* 29/12 the manager's board: a call she placed that rang the customer and did not become a conversation */
  if (!dur && c.steps && c.steps.dial_cust && c.rep.phone) await addStat(env, c.rep.phone, { miss: 1 }, c.ended_at).catch(() => {});
  /* 24/12: an incoming call from this customer rings the agent who last actually talked with them first (cc-inbound.js) */
  if (reason === 'answered' && c.rep.phone) await env.RATE.put('cclast:' + c.to, JSON.stringify({ phone: c.rep.phone, name: c.rep.name, at: c.ended_at }), { expirationTtl: 400 * 86400 }).catch(() => {});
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
  if (c.rep_leg && !c.rep_down) await hangup(env, c, d, c.rep_leg, 'r');
  if (c.cust_leg && !c.cust_down) await hangup(env, c, d, c.cust_leg, 'c');
  if (!(c.rec && c.rec.started) || (c.rec && (c.rec.saved || c.rec.failed))) await finalize(env, c, d);
  return c;
}

/* ── §6 events from the provider (already in the core's own words: see the interface) ── */
export async function handleEvent(env, ev, d = {}, prov = null) {
  const now = d.now ? d.now() : Date.now();
  prov = prov || providerOf(env, d);
  let id = ev.callId, leg = ev.leg;
  if (!id && ev.legId && prov) { const m = pj(await env.RATE.get(`repleg:${prov.id}:${ev.legId}`).catch(() => null)); if (m) { id = m.id; leg = m.leg; } }
  if (!callIdOk(id) || (leg !== 'r' && leg !== 'c')) return { ignored: 'not-a-rep-call' };
  const c = await getCall(env, id);
  if (!c) return { ignored: 'unknown-call' };
  if (prov && c.provider !== prov.id) return { ignored: 'other-provider' };
  prov = provOf(env, c, d);
  c.steps = c.steps || {};
  const type = ev.type;

  /* an answer that arrives after the call was closed (the other side gave up, the page pressed "סיום"): that leg is hung up, not left open */
  if (type === 'answered' && c.ended_at) { await hangup(env, c, d, ev.legId || (leg === 'r' ? c.rep_leg : c.cust_leg), leg + 'late'); return { did: 'late-answer-closed' }; }
  if (type === 'answered' && leg === 'r') {
    if (c.steps.dial_cust) return { dup: true };
    c.rep_leg = c.rep_leg || ev.legId;
    /* the switch is read again before the customer is dialled: turned off while her phone rang = the call stops here */
    if (!(await switchOn(env))) { await endCall(env, c, 'switched-off', d, now); return { did: 'switched-off' }; }
    c.steps.dial_cust = now; c.rep_answered_at = now; c.state = 'ringing_customer';
    await putCall(env, c);
    const r = await prov.dialCustomer(env, { id: c.id, to: e164(c.to), from: c.from, repLeg: c.rep_leg });
    if (r.leg) { c.cust_leg = r.leg; await mapLeg(env, c, r.leg, 'c'); }
    if (!r.ok) {
      c.carrier = { status: r.status, code: r.code, detail: r.detail };
      await refusedAlert(env, c, r, d);
      await endCall(env, c, 'carrier-refused', d, now);
      return { did: 'customer-dial-refused' };
    }
    await putCall(env, c);
    return { did: 'dial-customer' };
  }
  /* The conversation starts when BOTH are true, in whichever order the provider reports them: the legs are linked ('bridged')
     and the customer picked up ('answered' on her leg). A carrier may link the rep to a leg that is still ringing (that is how
     she hears ringback), so 'bridged' alone is not a conversation: nothing is recorded and no duration runs on a ringing phone. */
  if (type === 'answered' && leg === 'c') {
    if (c.cust_answered_at) return { dup: true };
    c.cust_answered_at = now; c.cust_leg = c.cust_leg || ev.legId; await putCall(env, c);
    if (!c.linked_at) return { did: 'customer-answered' };
  }
  if (type === 'bridged') {
    if (c.ended_at || c.steps.record) return { dup: true };
    if (!c.steps.dial_cust || !c.cust_leg) return { ignored: 'bridged-before-customer' };   /* a connection we did not ask for is not recorded */
    if (!c.linked_at) { c.linked_at = now; await putCall(env, c); }
    if (!c.cust_answered_at) return { did: 'linked-waiting-for-answer' };
  }
  if (type === 'bridged' || (type === 'answered' && leg === 'c')) {
    if (c.ended_at || c.steps.record) return { dup: true };
    c.steps.record = now; c.bridged_at = now; c.state = 'bridged'; c.rec = { started: now };
    await putCall(env, c);
    /* recording first: it never waits for the notice */
    const r = await prov.startRecording(env, { id: c.id, repLeg: c.rep_leg, custLeg: c.cust_leg });
    if (!r.ok) {
      c.rec = { failed: 'record_start ' + (r.status || ''), started: 0 };
      if (d.slackPost) await d.slackPost(env, `📞 *שיחת נציג/ה בלי הקלטה* · ${c.rep.name} → ${maskPhone(c.to)} · הספק סירב להקליט (${r.status || ''} ${r.detail || ''})`, { key: 'repcall_norec', sev: 'P1' }).catch(() => {});
    }
    /* the optional notice (default off): played to the customer once connected; a failure changes nothing else */
    c.notice = 'off';
    if (await noticeOn(env)) { const n = prov.playNotice ? await prov.playNotice(env, { id: c.id, repLeg: c.rep_leg, custLeg: c.cust_leg, url: env.REP_CALLS_NOTICE_URL }).catch(() => ({ ok: false })) : { ok: false }; c.notice = n.ok ? 'played' : 'failed'; }
    await putCall(env, c);
    return { did: r.ok ? 'record' : 'record-failed', notice: c.notice };
  }
  if (type === 'hangup') {
    if (leg === 'r') { if (c.rep_down) return { dup: true }; c.rep_down = now; } else { if (c.cust_down) return { dup: true }; c.cust_down = now; }
    const cause = String(ev.cause || 'normal');
    let reason = 'answered';
    if (!c.bridged_at) {
      if (leg === 'r' && !c.rep_answered_at) reason = /no_answer|busy|refused/.test(cause) ? 'rep-no-answer' : 'cancelled';
      else if (leg === 'c' && !c.cust_answered_at) reason = cause === 'busy' ? 'busy' : cause === 'refused' ? 'carrier-refused' : 'no-answer';
      else reason = c.end_reason || 'cancelled';
    }
    if (reason === 'carrier-refused') { c.carrier = { cause: ev.raw_cause || cause }; await refusedAlert(env, c, { status: 0, detail: ev.raw_cause || cause, money: !!ev.money }, d); }
    await endCall(env, c, reason, d, now);
    return { did: 'hangup', reason: c.end_reason };
  }
  if (type === 'recording') {
    if (c.rec && (c.rec.saved || c.rec.failed)) return { dup: true };
    const R = ev.recording || {}, url = String(R.url || '');
    const started = Number(R.started_at) || c.bridged_at || c.created;
    const ended = Number(R.ended_at) || c.ended_at || now;
    const kept = url ? await keepCall(env, { call_id: c.id, to_number: e164(c.to), start_timestamp: started, end_timestamp: ended, duration_ms: Math.max(0, ended - started), recording_url: url, transcript: '',
      disconnection_reason: c.end_reason || '' }, { agent: c.rep.name, token: c.ref.token || '', event_name: c.ref.event || '', outcome: '', max_bytes: MAX_REC_BYTES, fetch: () => prov.fetchRecording(env, R) }).catch(() => null) : null;
    c.rec = c.rec || {};
    c.rec.ref = R.ref || '';
    if (kept && kept.has_recording) {
      c.rec.saved = now; c.rec.bytes = kept.bytes; c.rec.name = kept.name; c.rec.channels = String(R.channels || '');
      c.rec.provider_deleted = await dropProviderCopy(env, c, d);   /* only after OUR copy exists */
    }
    else {
      /* the file did not land in our archive (too big, the link died, R2 refused): say so, loudly; the provider's copy is the only one, so it stays */
      c.rec.failed = url ? 'copy-failed' : 'no-url';
      if (d.slackPost) await d.slackPost(env, `📞 *הקלטת שיחת נציג/ה לא נשמרה אצלנו* · ${c.rep.name} → ${maskPhone(c.to)} · ${c.id} · הקובץ עדיין אצל הספק (${c.provider}), להוריד משם ידנית`, { key: 'repcall_reclost:' + c.id, sev: 'P1' }).catch(() => {});
    }
    await putCall(env, c);
    if (c.ended_at) await finalize(env, c, d);
    return { did: c.rec.saved ? 'recording-saved' : 'recording-failed' };
  }
  if (type === 'cost') {
    c.cost_legs = c.cost_legs || {};
    if (c.cost_legs[leg] != null) return { dup: true };
    const n = Number(ev.amount), cur = String(ev.currency || 'USD').toUpperCase();
    if (!Number.isFinite(n) || (cur !== 'USD' && cur !== 'ILS')) return { ignored: 'no-cost' };
    /* kept in ₪ (what the log shows); a USD figure is converted with the same rate the Shir rows use, and kept as reported too */
    c.cost_legs[leg] = cur === 'ILS' ? n : n * USD_ILS;
    c.cost_ils = Math.round(Object.values(c.cost_legs).reduce((a, b) => a + b, 0) * 100) / 100;
    if (cur === 'USD') { c.usd_legs = c.usd_legs || {}; c.usd_legs[leg] = n; c.cost_usd = Math.round(Object.values(c.usd_legs).reduce((a, b) => a + b, 0) * 1e5) / 1e5; }
    await putCall(env, c);
    return { did: 'cost' };
  }
  return { ignored: type };
}
async function refusedAlert(env, c, r, d) {
  if (!d.slackPost) return;
  await d.slackPost(env, `📞 *חיוג מוקלט של נציג/ה נדחה אצל ספק הטלפוניה (${c.provider})* · ${c.rep.name}${r.money ? ' · נראה שהיתרה נגמרה' : ''} · ${r.status || ''} ${r.detail || ''}`.trim(),
    { key: 'repcall_refused', sev: 'P1', action: 'לבדוק את היתרה אצל הספק' }).catch(() => {});
}

/* POST /api/rep-voice/<provider> (and /api/telnyx-voice): verify with the provider, translate, handle each event once */
export async function handleRepVoice(request, env, origin, d = {}, providerId = 'telnyx') {
  const prov = providerOf(env, d, providerId);
  if (!prov) return deny(404, 'unknown-provider', origin);
  const raw = await request.text();
  const now = d.now ? d.now() : Date.now();
  const v = await prov.verify(env, request, raw, now).catch(() => 'bad');
  if (v === 'unconfigured') return deny(503, 'webhook-not-configured', origin);
  if (v !== 'ok') return deny(401, 'bad-signature', origin);
  const events = prov.parse(raw, request);
  if (!Array.isArray(events)) return deny(400, 'bad-json', origin);
  if (!env.RATE) return deny(503, 'kv-not-bound', origin);
  const results = new Array(events.length);
  /* a recording closes the call's row, so inside one webhook it is handled LAST: a cost that came with it (one CDR) is on the row */
  const order = events.map((_, i) => i).sort((a, b) => (events[a].type === 'recording') - (events[b].type === 'recording') || a - b);
  for (const i of order) {
    const ev = events[i], evId = String(ev.eventId || '').slice(0, 80), k = `repevt:${prov.id}:${evId}`;
    if (evId && await env.RATE.get(k).catch(() => null)) { results[i] = { dup: true }; continue; }
    let out; try { out = await handleEvent(env, ev, d, prov); } catch (e) { return deny(500, 'handler-failed', origin); }   /* 500 → the provider delivers it again */
    if (evId) await env.RATE.put(k, '1', { expirationTtl: 2 * 86400 }).catch(() => {});
    results[i] = out;
  }
  return okJson({ ok: true, ...(results[0] || { ignored: 'not-a-rep-call' }), ...(results.length > 1 ? { results } : {}) }, origin);
}
export const handleTelnyxVoice = (request, env, origin, d) => handleRepVoice(request, env, origin, d, 'telnyx');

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
    const enabled = vals.rep_calls === 'on', miss = missing(env, d), rep = await repPhoneOf(env, me.email), ack = await ackOf(env, me.email);
    const busyId = await env.RATE.get('repbusy:' + me.email).catch(() => null);
    if (busyId) await sweepOpen(env, d, now).catch(() => {});   /* only when she has a call that may be stuck: no KV list on an ordinary page load */
    const live = busyId ? await getCall(env, busyId) : null;
    /* needs_ack: everything else is in place and only her one-time confirmation is missing — the pages show the button and ask for it on the first press */
    const reason = !enabled ? 'off' : miss.length ? 'not-configured' : !rep ? 'no-rep-phone' : !ack ? 'ack-required' : '';
    const acks = me.admin && b.acks === true ? await listAcks(env) : undefined;   /* only the מוקד page asks for the list: no KV list on other page loads */
    return jres(origin, { ok: true, can_dial: !reason, reason, he: reason ? ERR_HE[reason] : '', enabled, configured: !miss.length, ...(me.admin ? { missing: miss } : {}), admin: me.admin,
      my_phone: rep ? maskPhone(rep.phone) : '', shabbat, open_now: { lead: !shabbat && hoursOk('lead', now), client: !shabbat && hoursOk('client', now) },
      retention_months: retentionMonths(vals), live: live && !live.logged ? publicCall(live) : null,
      needs_ack: reason === 'ack-required', ack: ack ? { at: ack.at } : null, ack_text: ACK_TEXT, notice: vals.rep_calls_notice === 'on' ? (env.REP_CALLS_NOTICE_URL ? 'on' : 'on-no-file') : 'off', provider: (providerOf(env, d) || {}).id || '', ...(acks ? { acks } : {}) });
  }
  if (!me) return refuse(origin, 401, 'sign-in-required');
  if (!me.allowed) return refuse(origin, 403, 'role');

  if (action === 'ack') {
    /* the one-time statement, on record: who, when, the exact words, from where */
    if (b.agree !== true) return refuse(origin, 400, 'ack-required');
    const had = await ackOf(env, me.email);
    const rec = had || { email: me.email, name: me.name, at: new Date(now).toISOString(), text: ACK_TEXT, v: ACK_VERSION, ip: String(request.headers.get('CF-Connecting-IP') || '').slice(0, 60), ua: String(request.headers.get('User-Agent') || '').slice(0, 160) };
    if (!had) {
      await env.RATE.put('repack:' + me.email, JSON.stringify(rec));
      if (d.logEvent) await d.logEvent(env, { area: 'חיוג נציגים', action: `${me.name} אישר/ה: "${ACK_TEXT}"`, ok: true, review: true, detail: me.email }).catch(() => {});
    }
    return jres(origin, { ok: true, ack: { at: rec.at }, already: !!had });
  }
  if (action === 'dial') {
    if (!(await switchOn(env))) return refuse(origin, 503, 'off');
    const prov = providerOf(env, d);
    const miss = missing(env, d); if (miss.length) return refuse(origin, 503, 'not-configured', me.admin ? { missing: miss } : {});
    const rep = await repPhoneOf(env, me.email); if (!rep) return refuse(origin, 409, 'no-rep-phone');
    if (!(await ackOf(env, me.email))) return refuse(origin, 428, 'ack-required', { needs_ack: true, ack_text: ACK_TEXT });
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
    const c = { id: newCallId(now), v: 2, provider: prov.id, state: 'ringing_rep', created: now, from: e164(normPhone(env.REP_CALLS_FROM)), to, kind,
      rep: { email: me.email, name: me.name || rep.name, phone: rep.phone },
      ref: { type: /^(lead|client|guest)$/.test(String(ref0.type)) ? ref0.type : kind, id: clean(ref0.id, 60), token: kind === 'client' ? String(ref0.token) : '', name: clean(ref0.name, 60), event: clean(ref0.event, 80) }, steps: {} };
    await putCall(env, c);
    const r = await prov.dialRep(env, { id: c.id, to: e164(rep.phone), from: c.from });
    if (!r.ok || !r.leg) {
      /* refused at the carrier (an empty balance is the one seen in production, 24/11): nothing rang, nothing counts as a try */
      const money = !!r.money;
      c.state = 'ended'; c.ended_at = now; c.end_reason = 'carrier-refused'; c.carrier = { status: r.status, code: r.code, detail: r.detail }; c.logged = true;
      await putCall(env, c);
      await refusedAlert(env, c, r, d);
      if (d.logEvent) await d.logEvent(env, { area: 'חיוג נציגים', action: `${me.name}: החיוג נדחה אצל הספק`, ok: false, phone: to, detail: `${r.status} ${r.code} ${r.detail}`.trim() }).catch(() => {});
      return refuse(origin, 502, money ? 'carrier-balance' : 'carrier-refused', { id: c.id });
    }
    c.rep_leg = r.leg;
    await putCall(env, c);
    await mapLeg(env, c, r.leg, 'r');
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
  if (action === 'notice') {
    const on = b.on === true || b.on === 'on';
    const w = await writeSetting(env, 'rep_calls_notice', '', on ? 'on' : 'off', { who: me.email, reason: clean40(b.reason), now });
    if (d.logEvent) await d.logEvent(env, { area: 'חיוג נציגים', action: `הודעת "השיחה מוקלטת" ללקוח ${on ? 'הופעלה' : 'כובתה'} · ${me.name}`, ok: true, review: true, detail: `${w.before} → ${w.after}` }).catch(() => {});
    return jres(origin, { ok: true, notice: on ? (env.REP_CALLS_NOTICE_URL ? 'on' : 'on-no-file') : 'off' });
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
    for (const id of ids.slice(0, 200)) out.push({ id, ...(await purge(env, id, 'request:' + me.email, now, d)) });
    if (d.logEvent) await d.logEvent(env, { area: 'חיוג נציגים', action: `הקלטות שיחת נציג/ה נמחקו לפי בקשה · ${me.name}`, ok: true, review: true, phone: phone || '', detail: `${out.filter(x => x.purged).length} שיחות · ${clean40(b.reason)}` }).catch(() => {});
    return jres(origin, { ok: true, deleted: out.filter(x => x.purged).length, results: out });
  }
  return deny(400, 'unknown-action', origin);
}
/* who confirmed the recording statement, and when (the מוקד page shows it per rep) */
async function listAcks(env) {
  const out = [];
  for (const k of await listCalls(env, 'repack:')) { const a = pj(await env.RATE.get(k.name).catch(() => null)); if (a && a.at) out.push({ email: a.email || k.name.slice(7), name: a.name || '', at: a.at }); }
  return out.sort((a, b) => (a.at < b.at ? 1 : -1));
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
export async function purge(env, id, why, now = Date.now(), d = {}) {
  const c = await getCall(env, id);
  if (!c) return { purged: false, error: 'not-a-rep-call' };
  if (env.AUDIT_R2) { await env.AUDIT_R2.delete('rec/' + id).catch(() => {}); await env.AUDIT_R2.delete('rec-info/' + id + '.json').catch(() => {}); }
  await env.RATE.delete('rec:' + id).catch(() => {});
  await env.RATE.delete('recmeta:' + id).catch(() => {});
  if (c.rec && c.rec.ref && !c.rec.provider_deleted) c.rec.provider_deleted = await dropProviderCopy(env, c, d);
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
    const r = await purge(env, k.name.slice('repcall:'.length), 'retention:' + months + 'm', now, d); if (r.purged) purged++;
  }
  if (purged && d.logEvent) await d.logEvent(env, { area: 'חיוג נציגים', action: `הקלטות נציגים ישנות מ-${months} חודשים נמחקו`, ok: true, detail: `${purged} שיחות` }).catch(() => {});
  return { ok: true, closed, purged, months };
}
