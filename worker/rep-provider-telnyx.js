/* ============================================================================
   ishur.io · rep-provider-telnyx.js · the carrier behind the reps' recorded calls (29/11/2026)
   ----------------------------------------------------------------------------
   The FIRST implementation of the provider interface rep-calls.js talks to. Everything
   that knows Telnyx lives here; the guards, the storage, the log rows and the UI do not.
   A second carrier (an Israeli provider is being looked at) is one more file like this,
   registered in PROVIDERS (rep-calls.js) and chosen with REP_CALLS_PROVIDER.

   THE INTERFACE (every function gets env first; legs are the provider's own leg ids)
     id                         'telnyx' — stored on the call record; a call finishes with the provider it started on
     missing(env) → [names]     what is not configured (env var / secret names), [] when ready
     dialRep(env, {id, to, from, state})
                                rings the REP. → {ok, leg, status, code, detail, money}
                                money:true = refused because the account has no credit
     dialCustomer(env, {id, to, from, repLeg, state})
                                rings the CUSTOMER; the rep must hear ringback meanwhile, and the two
                                are connected when the customer answers. → same shape as dialRep
                                ({ok:false, leg} when a leg was created but could not be linked: the core closes it)
     startRecording(env, {id, repLeg, custLeg}) → {ok, status, detail}     both sides, one file
     playNotice(env, {id, repLeg, custLeg, url}) → {ok}                    optional: plays a file to the customer
     hangup(env, {id, leg, tag}) → {ok}
     supervise(env, {id, to, from, leg, role, bucket}) → same shape as dialRep     optional: a manager listens ('monitor') or whispers to the rep
     verify(env, request, raw, now) → 'ok' | 'bad' | 'unconfigured'        the webhook's signature
     parse(raw, request) → [event]                                         provider payload → the core's events:
         { eventId, type, callId?, leg?, legId?, ... }
           callId + leg ('r' | 'c') when the provider echoes our state back; otherwise legId and
           the core finds the call by the leg (it stores repleg:<provider>:<legId> at dial time)
         type 'answered'
              'bridged'    the two legs are linked (sent once, for the rep leg). It may come while the customer still rings:
                           the core starts the conversation only when it has BOTH 'bridged' and the customer's 'answered'.
                           A carrier whose "connected" already means she picked up emits both from that one event.
              'hangup'     + cause: 'normal' | 'no_answer' | 'busy' | 'refused' | 'cancel', money?: bool
              'recording'  + recording: {url, started_at, ended_at, channels, ref}   (ref: what dropRecording needs)
              'cost'       + amount (number), currency ('USD' | 'ILS')
         anything else is left out of the list
     fetchRecording(env, recording) → Response      the audio (auth headers, if the provider wants them)
     dropRecording(env, ref) → bool                 remove the provider's own copy (after ours is in R2; retention; delete-on-request)

   Telnyx specifics (checked against its OpenAPI spec, 28/11/2026):
     · our call id and the leg ride in client_state (base64 JSON), echoed on every webhook
     · ringback: the bridge command is sent as soon as the customer leg exists, with
       play_ringtone:true, ringtone:'il' — "play a ringtone if the call you want to bridge with
       has not yet been answered" — so the rep hears an Israeli ring and is connected on answer
     · speak has no Hebrew, so a notice is a pre-recorded file (playback_start)
     · webhooks: Ed25519 over "<telnyx-timestamp>|<raw body>", 5 minutes
     · every command carries a deterministic command_id (Telnyx ignores a repeat)
   ========================================================================== */
const API = 'https://api.telnyx.com/v2';
export const SIG_TOLERANCE_S = 300;
export const MAX_CALL_S = 90 * 60;

const pj = v => { try { return JSON.parse(v); } catch { return null; } };
const b64 = s => btoa(unescape(encodeURIComponent(s)));
const unb64 = s => { try { return decodeURIComponent(escape(atob(String(s || '')))); } catch { return ''; } };
export const stateOf = (id, leg) => b64(JSON.stringify({ rc: id, leg }));
export function readState(cs) { const j = pj(unb64(cs)); return j && /^rep_[a-z0-9_]{8,40}$/.test(String(j.rc || '')) && (j.leg === 'r' || j.leg === 'c') ? j : null; }

async function tx(env, path, body, method = 'POST') {
  const r = await fetch(API + path, { method, headers: { Authorization: 'Bearer ' + env.TELNYX_KEY, 'Content-Type': 'application/json' }, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}) }).catch(() => null);
  const j = r ? await r.json().catch(() => null) : null;
  const err = j && Array.isArray(j.errors) && j.errors[0] ? j.errors[0] : null;
  const out = { ok: !!(r && r.ok), status: r ? r.status : 0, data: (j && j.data) || null, code: err ? String(err.code || '') : '', detail: err ? String(err.detail || err.title || '').slice(0, 300) : '' };
  out.money = !out.ok && (out.status === 402 || /insufficient|balance|funds|credit|payment/i.test(out.detail));
  return out;
}
export { tx as telnyxTx };   /* 24/12: the inbound module (cc-inbound.js) sends its own commands through the same transport */
const act = (env, leg, name, body) => tx(env, `/calls/${encodeURIComponent(leg)}/actions/${name}`, body);
const dialBody = (env, o, leg) => ({ connection_id: env.TELNYX_CC_APP_ID, to: o.to, from: o.from, time_limit_secs: MAX_CALL_S, client_state: stateOf(o.id, leg),
  ...(env.REP_CALLS_WEBHOOK_URL ? { webhook_url: env.REP_CALLS_WEBHOOK_URL } : {}) });
const legOf = r => ({ ok: r.ok && !!(r.data && r.data.call_control_id), leg: (r.data && r.data.call_control_id) || '', status: r.status, code: r.code, detail: r.detail, money: r.money });

const bytes64 = s => { const bin = atob(String(s || '')); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
export async function verifySig(env, raw, sig, ts, now = Date.now()) {
  try {
    if (!env || !env.TELNYX_PUBLIC_KEY || !sig || !/^\d{9,11}$/.test(String(ts || ''))) return false;
    if (Math.abs(Math.floor(now / 1000) - Number(ts)) > SIG_TOLERANCE_S) return false;
    const pub = bytes64(env.TELNYX_PUBLIC_KEY), s = bytes64(sig);
    if (pub.length !== 32 || s.length !== 64) return false;
    const key = await crypto.subtle.importKey('raw', pub, { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'Ed25519' }, key, s, new TextEncoder().encode(`${ts}|${raw}`));
  } catch { return false; }
}
const CAUSE = { normal_clearing: 'normal', user_busy: 'busy', timeout: 'no_answer', no_answer: 'no_answer', originator_cancel: 'cancel', call_rejected: 'refused', time_limit: 'normal' };

export const telnyx = {
  id: 'telnyx',
  missing: env => ['TELNYX_KEY', 'TELNYX_CC_APP_ID', 'TELNYX_PUBLIC_KEY'].filter(k => !env[k]),
  async dialRep(env, o) { return legOf(await tx(env, '/calls', { ...dialBody(env, o, 'r'), timeout_secs: 25, command_id: o.id + '-dr' })); },
  async dialCustomer(env, o) {
    const r = legOf(await tx(env, '/calls', { ...dialBody(env, o, 'c'), link_to: o.repLeg, timeout_secs: 30, command_id: o.id + '-dc' }));
    if (!r.ok) return r;
    /* the ring the rep hears, and the connection the moment the customer picks up */
    const b = await act(env, o.repLeg, 'bridge', { call_control_id: r.leg, play_ringtone: true, ringtone: 'il', client_state: stateOf(o.id, 'r'), command_id: o.id + '-b' });
    return b.ok ? r : { ok: false, leg: r.leg, status: b.status, code: b.code, detail: b.detail || 'bridge refused', money: b.money };
  },
  async startRecording(env, o) { const r = await act(env, o.repLeg, 'record_start', { format: 'mp3', channels: 'dual', client_state: stateOf(o.id, 'r'), command_id: o.id + '-rec' }); return { ok: r.ok, status: r.status, detail: r.detail }; },
  async playNotice(env, o) { const r = await act(env, o.custLeg, 'playback_start', { audio_url: o.url, client_state: stateOf(o.id, 'c'), command_id: o.id + '-n' }); return { ok: r.ok }; },
  /* 29/12 a manager joins a live call (the page "מוקד אנושי"): rings o.to and attaches it to the REP's leg. role 'monitor' = nobody
     hears her, 'whisper' = only the rep hears her. Telnyx Dial: supervise_call_control_id + supervisor_role
     (https://developers.telnyx.com/api-reference/call-commands/dial); its default role is 'barge', so the role is always sent.
     No client_state on purpose: this leg's webhooks must not be read as the rep's or the customer's leg (its hangup would end the call). */
  async supervise(env, o) {
    const role = o.role === 'whisper' ? 'whisper' : 'monitor';
    return legOf(await tx(env, '/calls', { connection_id: env.TELNYX_CC_APP_ID, to: o.to, from: o.from, timeout_secs: 25, time_limit_secs: MAX_CALL_S,
      supervise_call_control_id: o.leg, supervisor_role: role, command_id: `${o.id}-s${role === 'whisper' ? 'w' : ''}${o.bucket || 0}`, ...(env.REP_CALLS_WEBHOOK_URL ? { webhook_url: env.REP_CALLS_WEBHOOK_URL } : {}) }));
  },
  async hangup(env, o) { if (!o.leg) return { ok: false }; const r = await act(env, o.leg, 'hangup', { command_id: `${o.id}-h${o.tag || ''}` }); return { ok: r.ok }; },
  async verify(env, request, raw, now) {
    if (!env.TELNYX_PUBLIC_KEY) return 'unconfigured';
    return (await verifySig(env, raw, request.headers.get('telnyx-signature-ed25519') || '', request.headers.get('telnyx-timestamp') || '', now)) ? 'ok' : 'bad';
  },
  parse(raw) {
    const j = pj(raw), ev = j && j.data;
    if (!ev || !ev.event_type) return null;                 /* not a Telnyx event at all */
    const p = ev.payload || {}, st = readState(p.client_state);
    if (!st) return [];                                     /* a call that is not ours (Shir's number shares the account) */
    const base = { eventId: String(ev.id || '').slice(0, 80), callId: st.rc, leg: st.leg, legId: String(p.call_control_id || '') };
    const t = String(ev.event_type);
    if (t === 'call.answered') return [{ ...base, type: 'answered' }];
    if (t === 'call.bridged') return st.leg === 'r' ? [{ ...base, type: 'bridged' }] : [];
    if (t === 'call.hangup') { const sip = String(p.sip_hangup_cause || ''); const cause = CAUSE[String(p.hangup_cause || '')] || (/^(402|403|503)$/.test(sip) ? 'refused' : 'normal'); return [{ ...base, type: 'hangup', cause, money: sip === '402', raw_cause: String(p.hangup_cause || '') + (sip ? '/' + sip : '') }]; }
    if (t === 'call.recording.saved') {
      const url = (p.recording_urls && (p.recording_urls.mp3 || p.recording_urls.wav)) || (p.public_recording_urls && (p.public_recording_urls.mp3 || p.public_recording_urls.wav)) || '';
      return [{ ...base, type: 'recording', recording: { url, started_at: Date.parse(p.recording_started_at || '') || 0, ended_at: Date.parse(p.recording_ended_at || '') || 0, channels: String(p.channels || ''), ref: String(p.call_leg_id || '') } }];
    }
    if (t === 'call.cost') { const n = Number(p.total_cost); return String(p.status || 'success') === 'success' && Number.isFinite(n) ? [{ ...base, type: 'cost', amount: n, currency: 'USD' }] : []; }
    return [];
  },
  fetchRecording: (_env, rec) => fetch(rec.url),            /* a signed link, valid for 10 minutes */
  /* Telnyx's own copy, found by the recorded leg: GET /recordings?filter[call_leg_id] → DELETE /recordings/<id> */
  async dropRecording(env, ref) {
    if (!env.TELNYX_KEY || !/^[0-9a-zA-Z-]{8,80}$/.test(String(ref || ''))) return false;
    const l = await tx(env, '/recordings?filter[call_leg_id]=' + encodeURIComponent(ref), null, 'GET');
    if (!l.ok || !Array.isArray(l.data)) return false;
    let all = true;
    for (const rec of l.data) { if (!rec || !rec.id) continue; const r = await tx(env, '/recordings/' + encodeURIComponent(rec.id), null, 'DELETE'); if (!r.ok && r.status !== 404) all = false; }
    return all;
  },
};
