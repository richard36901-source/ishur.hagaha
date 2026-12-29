/* ============================================================================
   ishur.io · cc-inbound.js · the call centre: an incoming call to the centre's number (24/12/2026)
   ----------------------------------------------------------------------------
   Richard 23/12. A customer calls the centre's number (env CC_NUMBER, on the Telnyx Call
   Control application TELNYX_CC_APP_ID). The Worker answers and decides:

     switch off (KV ccset:inbound != 'on')  → the call is rejected (busy). Nothing else runs.
     Shabbat (Fri 14:00 → Sun 06:00)        → "closed" + voicemail. No agent's phone rings.
     an agent is available (her switch, cc.js = the open shift of callers.js)
        inside the hours   → "מיד מחברים" + the agents ring, one after the other
        outside the hours  → the hours + "בודקים אם יש נציגה זמינה" + the agents ring
     nobody available / nobody took it      → "אין נציגה זמינה" (+ the hours when closed)
                                               + a voicemail after the beep

   The order of the agents: the one who LAST ACTUALLY TALKED with this caller comes first
   (cclast:<caller> — written when a conversation was connected, here and in rep-calls),
   then the others.

   An agent's phone that "answers" may be her voicemail, so the customer is connected only
   after she presses a key: she hears who is calling (a customer / a lead / an unknown
   number) and "הקישי על מקש כלשהו". No key in 10 seconds = the next agent. (KV
   ccset:confirm_key = 'off' connects on answer.)

   Connected → both sides are recorded in one file, kept in OUR archive (audit.keepCall, R2
   rec/<id>), the carrier's copy is removed, ONE row goes to the calls log (the agent's
   name, phone = the caller), her talk clock moves (cc.addTalk), cclast is written.
   A voicemail → the file is kept the same way, one row (answer "הודעה קולית"), an activity
   on the lead, and a task for the agent who last talked with the caller (nobody yet: the
   default task person). A caller who hung up before anybody took the call → the same,
   "שיחה שלא נענתה", no file.

   Nothing here sends a WhatsApp: "או לשלוח לנו הודעה בוואטסאפ" is only said to the caller.

   The prompts are files (Telnyx cannot speak Hebrew): CC_AUDIO_BASE + '/<name>.mp3'
     greet_open · greet_closed · no_agent · no_agent_closed · hello_no_agent · hello_no_agent_closed · closed_vm · ring
     whisper_client · whisper_lead · whisper_unknown
   A prompt that cannot be played never stops a call: the flow goes on to its next step.

   KV  ccin:<id>          the call (id in_<time>_<hex>)
       ccleg:<leg id>     → {id, leg: 'c' | 'a'}   (TTL 1 day)
       ccevt:<event id>   a webhook already handled (TTL 2 days)
       cclive:<id>        '1' while the call is up (the live list, and "listen")
       cclast:<caller>    {phone, name, at} the agent who last talked with this caller
   Every step is marked on the record before its command is sent: a webhook delivered twice
   does nothing twice.
   §1 pure · §2 the carrier · §3 the flow · §4 the webhook · §5 live calls and listening
   ========================================================================== */
import { keepCall } from './audit.js';
import { stream } from './evlog.js';
import { telnyxTx, verifySig } from './rep-provider-telnyx.js';
import { inHours, addTalk, addStat, addCentreMiss, maskPhone } from './cc.js';

const pj = v => { try { return JSON.parse(v); } catch { return null; } };
const b64 = s => btoa(unescape(encodeURIComponent(s)));
const unb64 = s => { try { return decodeURIComponent(escape(atob(String(s || '')))); } catch { return ''; } };
export const MAX_CALL_S = 90 * 60, RING_S = 20, CONFIRM_MS = 10000, VM_MAX_S = 120;
const PROMPTS = ['greet_open', 'greet_closed', 'no_agent', 'no_agent_closed', 'hello_no_agent', 'hello_no_agent_closed', 'closed_vm', 'ring', 'whisper_client', 'whisper_lead', 'whisper_unknown'];

/* ── §1 pure ─────────────────────────────────────────────────────────────── */
export const digits = p => String(p || '').replace(/\D/g, '');
export const e164 = p => '+' + digits(p);
export function newId(now = Date.now()) { return 'in_' + now.toString(36) + '_' + [...crypto.getRandomValues(new Uint8Array(6))].map(x => x.toString(16).padStart(2, '0')).join(''); }
export const idOk = id => /^in_[a-z0-9]{6,12}_[0-9a-f]{12}$/.test(String(id || ''));
export const stateOf = (id, leg, n, pb) => b64(JSON.stringify({ cc: id, leg, ...(n == null ? {} : { n }), ...(pb ? { pb } : {}) }));
export function readState(cs) { const j = pj(unb64(cs)); return j && idOk(j.cc) && (j.leg === 'c' || j.leg === 'a' || j.leg === 's') ? j : null; }
/* the agents to ring, in order: the one who last talked with the caller first */
export function orderAgents(available, last, routing) {
  /* 29/12 routing (KV ccset:routing = {order: [phones], off: [phones]}, the page "מוקד אנושי"): an agent switched off there is
     never rung; the others keep the manager's order. No key = the order of before (longest available first). */
  const off = new Set((routing && routing.off) || []), ord = (routing && routing.order) || [];
  const pos = p => { const i = ord.indexOf(p); return i < 0 ? 1e6 : i; };
  const a = (available || []).filter(x => !off.has(x.phone)).sort((x, y) => (pos(x.phone) - pos(y.phone)) || ((x.since || 0) - (y.since || 0)));
  const i = last ? a.findIndex(x => x.phone === last) : -1;
  return i > 0 ? [a[i], ...a.slice(0, i), ...a.slice(i + 1)] : a;
}
export const readRouting = async env => { const r = pj(await env.RATE.get('ccset:routing').catch(() => null)); return r && typeof r === 'object' ? { order: Array.isArray(r.order) ? r.order.map(String) : [], off: Array.isArray(r.off) ? r.off.map(String) : [] } : null; };
/* what the caller hears first, and whether agents are rung */
export function plan({ shabbat, open, agents }) {
  if (shabbat) return { greet: 'closed_vm', ring: false, vmPrompt: '' };
  if (agents > 0) return { greet: open ? 'greet_open' : 'greet_closed', ring: true, vmPrompt: open ? 'no_agent' : 'no_agent_closed' };
  return { greet: open ? 'hello_no_agent' : 'hello_no_agent_closed', ring: false, vmPrompt: '' };   /* the same words as no_agent, after "שלום, הגעתם ל…" */
}
const KIND_HE = { client: 'לקוח', lead: 'ליד', unknown: 'מספר לא מוכר' };
const END_HE = { answered: 'שיחה', voicemail: 'הודעה קולית', missed: 'שיחה שלא נענתה', rejected: 'המוקד כבוי' };

/* ── §2 the carrier (Telnyx Call Control) ─────────────────────────────────── */
const tx = (env, d, path, body, method) => (d.tx || telnyxTx)(env, path, body, method);
const act = (env, d, leg, name, body) => tx(env, d, `/calls/${encodeURIComponent(leg)}/actions/${name}`, body);
const audio = (env, name) => String(env.CC_AUDIO_BASE || '').replace(/\/$/, '') + '/' + name + '.mp3';
/* the tag rides in client_state, so the "playback ended" webhook says WHICH prompt ended (a stopped ring must not start the voicemail) */
const play = (env, d, c, leg, name, tag, extra = {}) => act(env, d, leg, 'playback_start', { audio_url: audio(env, name), client_state: stateOf(c.id, leg === c.caller_leg ? 'c' : 'a', null, tag), command_id: `${c.id}-p${tag}`, ...extra });
const stopPlay = (env, d, c, leg, tag) => act(env, d, leg, 'playback_stop', { command_id: `${c.id}-ps${tag}` }).catch(() => ({ ok: false }));
const hang = (env, d, c, leg, tag) => (leg ? act(env, d, leg, 'hangup', { command_id: `${c.id}-h${tag}` }).catch(() => ({ ok: false })) : Promise.resolve({ ok: false }));

/* ── §3 the flow ─────────────────────────────────────────────────────────── */
const getCall = async (env, id) => (idOk(id) ? pj(await env.RATE.get('ccin:' + id).catch(() => null)) : null);
const putCall = (env, c) => env.RATE.put('ccin:' + c.id, JSON.stringify(c), { expirationTtl: 400 * 86400 });
const mapLeg = (env, c, leg, which) => env.RATE.put('ccleg:' + leg, JSON.stringify({ id: c.id, leg: which }), { expirationTtl: 86400 }).catch(() => {});
export const inboundOn = async env => (await env.RATE.get('ccset:inbound').catch(() => null)) === 'on';
export const configured = env => !!(env.TELNYX_KEY && env.TELNYX_CC_APP_ID && env.TELNYX_PUBLIC_KEY && env.CC_NUMBER && env.CC_AUDIO_BASE && env.AUDIT_R2);

async function availableAgents(env) {
  const page = await env.RATE.list({ prefix: 'callshift:', limit: 1000 }).catch(() => null), out = [];
  for (const k of (page && page.keys) || []) {
    const phone = k.name.slice('callshift:'.length), open = pj(await env.RATE.get(k.name).catch(() => null)), rec = pj(await env.RATE.get('caller:' + phone).catch(() => null));
    if (open && open.in && rec && rec.active !== false && /^9725\d{8}$/.test(phone)) out.push({ phone, name: String(rec.name || '').slice(0, 40), email: String(rec.email || ''), since: open.in });
  }
  return out;
}
async function ringNext(env, c, d, now) {
  const a = c.agents[c.ai];
  if (!a) return toVoicemail(env, c, d, now, c.vm_prompt);
  c.state = 'ringing'; c.agent = { ...a, rung_at: now }; c.steps['ring' + c.ai] = now; await putCall(env, c);
  const r = await tx(env, d, '/calls', { connection_id: env.TELNYX_CC_APP_ID, to: e164(a.phone), from: e164(env.CC_NUMBER), timeout_secs: RING_S, time_limit_secs: MAX_CALL_S, link_to: c.caller_leg,
    client_state: stateOf(c.id, 'a', c.ai), command_id: `${c.id}-d${c.ai}` });
  const leg = r && r.data && r.data.call_control_id;
  if (!r.ok || !leg) { c.agent.refused = `${r.status} ${r.detail || ''}`.trim(); c.ai++; await putCall(env, c);
    if (d.alert) await d.alert(env, 'מוקד', `הספק לא הוציא שיחה למוקדנית ${a.name}${r.money ? ' (נראה שהיתרה נגמרה)' : ''}`, c.agent.refused, { key: 'cc_agent_refused' }).catch(() => {});
    return ringNext(env, c, d, now); }
  c.agent.leg = leg; await putCall(env, c); await mapLeg(env, c, leg, 'a');
  return { did: 'ring', agent: a.name };
}
async function toVoicemail(env, c, d, now, prompt) {
  if (c.steps.vm) return { dup: true };
  c.steps.vm = now; c.state = 'voicemail'; c.agent = null; await putCall(env, c);
  await stopPlay(env, d, c, c.caller_leg, 'vm');
  if (prompt) { const p = await play(env, d, c, c.caller_leg, prompt, 'vm'); if (p.ok) return { did: 'voicemail-prompt' }; }
  return startVm(env, c, d, now);
}
async function startVm(env, c, d, now) {
  if (c.steps.vmrec) return { dup: true };
  c.steps.vmrec = now; c.rec = { started: now, vm: true }; await putCall(env, c);
  const r = await act(env, d, c.caller_leg, 'record_start', { format: 'mp3', channels: 'single', play_beep: true, max_length: VM_MAX_S, timeout_secs: 6, client_state: stateOf(c.id, 'c'), command_id: `${c.id}-vr` });
  if (!r.ok) { c.rec = { failed: 'record_start ' + (r.status || '') }; await putCall(env, c); await hang(env, d, c, c.caller_leg, 'vmf'); }
  return { did: r.ok ? 'voicemail-record' : 'voicemail-failed' };
}
async function connect(env, c, d, now) {
  if (c.steps.bridge) return { dup: true };
  c.steps.bridge = now; c.state = 'bridged'; c.bridged_at = now; c.rec = { started: now }; await putCall(env, c);
  await stopPlay(env, d, c, c.caller_leg, 'b');
  const b = await act(env, d, c.caller_leg, 'bridge', { call_control_id: c.agent.leg, client_state: stateOf(c.id, 'c'), command_id: `${c.id}-b` });
  if (!b.ok) { c.bridged_at = 0; c.steps.bridge = 0; c.rec = null; await hang(env, d, c, c.agent.leg, 'bf'); c.ai++; await putCall(env, c); return ringNext(env, c, d, now); }
  const r = await act(env, d, c.caller_leg, 'record_start', { format: 'mp3', channels: 'dual', client_state: stateOf(c.id, 'c'), command_id: `${c.id}-rec` });
  if (!r.ok) { c.rec = { failed: 'record_start ' + (r.status || '') };
    if (d.slackPost) await d.slackPost(env, `📞 *שיחה נכנסת למוקד בלי הקלטה* · ${c.agent.name} ← ${maskPhone(c.from)} · הספק סירב להקליט (${r.status || ''})`, { key: 'cc_norec', sev: 'P1' }).catch(() => {}); }
  await env.RATE.put('cclast:' + c.from, JSON.stringify({ phone: c.agent.phone, name: c.agent.name, at: now }), { expirationTtl: 400 * 86400 }).catch(() => {});
  await putCall(env, c);
  return { did: 'connected', agent: c.agent.name };
}
/* the call is over: ONE row, the clocks, the task */
async function finalize(env, c, d, now) {
  if (c.logged) return c;
  c.logged = true; c.ended_at = c.ended_at || now; await putCall(env, c);
  await env.RATE.delete('cclive:' + c.id).catch(() => {});
  const talked = !!c.bridged_at, vm = !!(c.rec && c.rec.vm && c.rec.saved), reason = c.rejected ? 'rejected' : talked ? 'answered' : vm ? 'voicemail' : 'missed';
  const dur = talked ? Math.max(0, Math.round((c.ended_at - c.bridged_at) / 1000)) : 0;
  const who = c.who.name || maskPhone(c.from), agent = talked ? c.agent.name : 'מוקד';
  await stream(env, { kind: 'call', area: agent, ok: talked, phone: c.from,
    action: `📞 ${who} → ${agent}${dur ? ' · ' + dur + ' שנ׳' : ''} · ${END_HE[reason]}`,
    data: { call_id: c.id, agent, kind: 'rep', direction: 'inbound', from: c.from, rep_email: talked ? c.agent.email : '', customer_kind: c.who.kind, guest_name: c.who.name || '', event_name: c.who.event || '',
      ref_token: c.who.token || '', duration_s: dur, answer: END_HE[reason], outcome: '', disconnection: talked ? '' : 'cc:' + reason, recording: c.rec && c.rec.saved ? '/rec/' + c.id : '', recording_name: (c.rec && c.rec.name) || '',
      provider: 'telnyx', cost_usd: c.cost_usd == null ? null : c.cost_usd, started_at: new Date(c.created).toISOString(), rang: (c.agents || []).slice(0, c.ai + 1).map(a => a.name) },
    cost: 0 }).catch(() => {});
  if (talked && dur) await addTalk(env, c.agent.phone, dur, c.ended_at).catch(() => {});
  /* 29/12 the board's counters: every agent who was rung and did not take it, and a call nobody took */
  if (!c.rejected) { for (const a of (c.agents || []).slice(0, c.ai)) if (!(talked && a.phone === c.agent.phone)) await addStat(env, a.phone, { miss: 1 }, c.ended_at).catch(() => {});
    if (!talked) await addCentreMiss(env, c.ended_at).catch(() => {}); }
  if (reason === 'voicemail' || reason === 'missed') {
    const last = pj(await env.RATE.get('cclast:' + c.from).catch(() => null)), lastRec = last ? pj(await env.RATE.get('caller:' + last.phone).catch(() => null)) : null;
    const local = digits(c.from).replace(/^972/, '0'), he = reason === 'voicemail' ? 'השאיר/ה הודעה קולית במוקד' : 'התקשר/ה למוקד ולא נענה';
    if (d.openTask) await d.openTask(env, { title: `לחזור אל ${c.who.name || local} · ${he}`, source: 'callcenter', key: 'cc:' + c.id, assignee: (lastRec && lastRec.email) || '',
      text: `${KIND_HE[c.who.kind] || ''} ${c.who.name || ''} ${local}\n${he} ב-${d.heTime ? d.heTime(c.created) : new Date(c.created).toISOString()}.${c.rec && c.rec.saved ? '\nההקלטה: בכרטיס, תחת הקלטות שיחה, וביומן השיחות.' : ''}${last ? `\nדיבר/ה לאחרונה עם ${last.name}.` : ''}` }, now).catch(() => {});
    if (d.leadNote) await d.leadNote(env, c.from, `📞 ${he}${c.rec && c.rec.saved ? ' (הקלטה ביומן השיחות)' : ''}`, now).catch(() => {});
  }
  return c;
}
async function endCall(env, c, d, now) {
  if (!c.ended_at) c.ended_at = now;
  c.state = 'ended'; await putCall(env, c);
  if (c.agent && c.agent.leg && !c.agent.down) await hang(env, d, c, c.agent.leg, 'a');
  if (!c.caller_down) await hang(env, d, c, c.caller_leg, 'c');
  const waiting = c.rec && c.rec.started && !c.rec.saved && !c.rec.failed;
  if (!waiting) await finalize(env, c, d, now);
  return c;
}

export async function handleInbound(env, ev, d = {}) {
  const now = d.now ? d.now() : Date.now();
  const p = ev.payload || {}, t = String(ev.event_type || ''), leg = String(p.call_control_id || '');
  /* a new call to the centre's number */
  if (t === 'call.initiated' && String(p.direction) === 'incoming' && !readState(p.client_state)) {
    if (digits(p.to) !== digits(env.CC_NUMBER)) return { ignored: 'other-number' };
    const had = pj(await env.RATE.get('ccleg:' + leg).catch(() => null)); if (had) return { dup: true };
    const from = digits(p.from);
    const c = { id: newId(now), v: 1, created: now, from, to: digits(p.to), caller_leg: leg, state: 'new', steps: {}, agents: [], ai: 0, who: { kind: 'unknown', name: '' } };
    await mapLeg(env, c, leg, 'c');
    if (!(await inboundOn(env)) || !configured(env)) { c.rejected = true; c.state = 'ended'; c.ended_at = now; c.logged = true; await putCall(env, c);
      await act(env, d, leg, 'reject', { cause: 'USER_BUSY', command_id: `${c.id}-rj` }).catch(() => {}); return { did: 'rejected-off' }; }
    if (d.whoIs) { try { const w = await d.whoIs(env, from); if (w && w.kind) c.who = { kind: w.kind, name: String(w.name || '').slice(0, 60), token: w.token || '', event: String(w.event || '').slice(0, 80) }; } catch {} }
    await putCall(env, c); await env.RATE.put('cclive:' + c.id, '1', { expirationTtl: 3 * 3600 }).catch(() => {});
    const a = await act(env, d, leg, 'answer', { client_state: stateOf(c.id, 'c'), command_id: `${c.id}-an` });
    if (!a.ok) { c.state = 'ended'; c.ended_at = now; await putCall(env, c); await finalize(env, c, d, now); return { did: 'answer-failed' }; }
    return { did: 'answer' };
  }
  let st = readState(p.client_state);
  if (!st && leg) { const m = pj(await env.RATE.get('ccleg:' + leg).catch(() => null)); if (m) st = { cc: m.id, leg: m.leg }; }
  if (!st) return { ignored: 'not-a-centre-call' };
  if (st.leg === 's') return { ignored: 'listener' };
  const c = await getCall(env, st.cc); if (!c) return { ignored: 'unknown-call' };
  const isCaller = leg === c.caller_leg || (st.leg === 'c' && !leg), isAgent = !!(c.agent && c.agent.leg === leg);

  if (t === 'call.answered' && isCaller) {
    if (c.steps.greet) return { dup: true };
    const agents = orderAgents(await availableAgents(env), (pj(await env.RATE.get('cclast:' + c.from).catch(() => null)) || {}).phone, await readRouting(env));
    const pl = plan({ shabbat: d.shabbatHold ? !!d.shabbatHold(now) : false, open: inHours(now), agents: agents.length });
    c.steps.greet = now; c.agents = pl.ring ? agents : []; c.ai = 0; c.vm_prompt = pl.vmPrompt; c.state = 'greeting'; c.ringing = pl.ring; await putCall(env, c);
    const g = await play(env, d, c, c.caller_leg, pl.greet, 'g');
    if (!g.ok) { if (pl.ring) return afterGreet(env, c, d, now); c.steps.vm = now; c.state = 'voicemail'; await putCall(env, c); return startVm(env, c, d, now); }
    return { did: 'greet', greet: pl.greet };
  }
  if (t === 'call.playback.ended' && isCaller) {
    if (c.ended_at) return { ignored: 'ended' };
    if (st.pb === 'g') { if (c.ringing) return afterGreet(env, c, d, now); if (c.steps.vm) return { dup: true }; c.steps.vm = now; c.state = 'voicemail'; await putCall(env, c); return startVm(env, c, d, now); }
    if (st.pb === 'vm') return startVm(env, c, d, now);
    return { ignored: 'playback' };
  }
  if (t === 'call.answered' && isAgent) {
    if (c.ended_at || c.caller_down) { await hang(env, d, c, leg, 'late'); return { did: 'late-answer-closed' }; }
    if (c.agent.answered_at) return { dup: true };
    c.agent.answered_at = now; c.state = 'confirm'; await putCall(env, c);
    const w = 'whisper_' + (KIND_HE[c.who.kind] ? c.who.kind : 'unknown');
    if ((await env.RATE.get('ccset:confirm_key').catch(() => null)) === 'off') { await play(env, d, c, leg, w, 'w' + c.ai).catch(() => {}); return connect(env, c, d, now); }
    const gth = await act(env, d, leg, 'gather_using_audio', { audio_url: audio(env, w), minimum_digits: 1, maximum_digits: 1, maximum_tries: 2, timeout_millis: CONFIRM_MS, terminating_digit: '', valid_digits: '0123456789*#',
      client_state: stateOf(c.id, 'a', c.ai), command_id: `${c.id}-g${c.ai}` });
    if (!gth.ok) return connect(env, c, d, now);          /* the prompt could not be played: she did answer, connect */
    return { did: 'confirm' };
  }
  if (t === 'call.gather.ended' && isAgent) {
    if (c.steps.bridge || c.ended_at) return { dup: true };
    if (String(p.digits || '').length >= 1) return connect(env, c, d, now);
    c.agent.no_key = now; await putCall(env, c); await hang(env, d, c, leg, 'nk' + c.ai);       /* a voicemail box, or she did not press: its hangup rings the next one */
    return { did: 'no-key' };
  }
  if (t === 'call.hangup') {
    if (isCaller) { if (c.caller_down) return { dup: true }; c.caller_down = now; await putCall(env, c); await endCall(env, c, d, now); return { did: 'caller-hangup' }; }
    if (isAgent) {
      if (c.agent.down) return { dup: true };
      c.agent.down = now; await putCall(env, c);
      if (c.bridged_at || c.ended_at) { await endCall(env, c, d, now); return { did: 'agent-hangup' }; }
      c.ai++; await putCall(env, c); return ringNext(env, c, d, now);       /* she did not take it */
    }
    return { ignored: 'old-leg' };
  }
  if (t === 'call.recording.saved') {
    if (c.rec && (c.rec.saved || c.rec.failed === 'copy-failed')) return { dup: true };
    const url = (p.recording_urls && (p.recording_urls.mp3 || p.recording_urls.wav)) || (p.public_recording_urls && (p.public_recording_urls.mp3 || p.public_recording_urls.wav)) || '';
    const started = Date.parse(p.recording_started_at || '') || (c.rec && c.rec.started) || c.created, ended = Date.parse(p.recording_ended_at || '') || c.ended_at || now;
    const kept = url ? await keepCall(env, { call_id: c.id, from_number: e164(c.from), start_timestamp: started, end_timestamp: ended, duration_ms: Math.max(0, ended - started), recording_url: url, transcript: '', disconnection_reason: '' },
      { agent: c.bridged_at ? c.agent.name : 'מוקד', token: c.who.token || '', event_name: c.who.event || '', outcome: '', max_bytes: 90 * 1024 * 1024, fetch: () => (d.fetchRec || fetch)(url) }).catch(() => null) : null;
    c.rec = c.rec || {};
    if (kept && kept.has_recording) { c.rec.saved = now; c.rec.name = kept.name; c.rec.bytes = kept.bytes;
      const ref = String(p.call_leg_id || ''); if (ref && d.dropRecording) c.rec.provider_deleted = !!(await d.dropRecording(env, ref).catch(() => false)); }
    else { c.rec.failed = 'copy-failed'; if (d.slackPost) await d.slackPost(env, `📞 *הקלטה של שיחה נכנסת למוקד לא נשמרה אצלנו* · ${maskPhone(c.from)} · ${c.id} · הקובץ עדיין אצל הספק`, { key: 'cc_reclost:' + c.id, sev: 'P1' }).catch(() => {}); }
    await putCall(env, c);
    if (c.rec.vm && !c.caller_down && !c.ended_at) { await endCall(env, c, d, now); return { did: 'voicemail-saved' }; }   /* the message hit its limit: close the call */
    if (c.ended_at) await finalize(env, c, d, now);
    return { did: c.rec.saved ? 'recording-saved' : 'recording-failed' };
  }
  if (t === 'call.cost') {
    const n = Number(p.total_cost); c.cost_legs = c.cost_legs || {};
    if (!Number.isFinite(n) || c.cost_legs[leg] != null) return { ignored: 'cost' };
    c.cost_legs[leg] = n; c.cost_usd = Math.round(Object.values(c.cost_legs).reduce((a, b) => a + b, 0) * 1e5) / 1e5; await putCall(env, c);
    return { did: 'cost' };
  }
  return { ignored: t };
}
async function afterGreet(env, c, d, now) {
  if (c.steps.hold) return { dup: true };
  c.steps.hold = now; await putCall(env, c);
  await play(env, d, c, c.caller_leg, 'ring', 'r', { loop: 'infinity' }).catch(() => {});     /* what the caller hears while her phone rings */
  return ringNext(env, c, d, now);
}

/* ── §4 the webhook: POST /api/telnyx-voice. Returns null when the event is not a centre call (rep-calls takes it). ── */
export async function tryInbound(env, raw, headers, d = {}) {
  const j = pj(raw), ev = j && j.data;
  if (!ev || !ev.event_type || !env.RATE) return null;
  const p = ev.payload || {};
  const mine = readState(p.client_state) || (String(ev.event_type) === 'call.initiated' && String(p.direction) === 'incoming')
    || (p.call_control_id && await env.RATE.get('ccleg:' + p.call_control_id).catch(() => null));
  if (!mine) return null;
  const now = d.now ? d.now() : Date.now();
  if (!env.TELNYX_PUBLIC_KEY) return { status: 503, body: { ok: false, error: 'webhook-not-configured' } };
  if (!(await (d.verify || verifySig)(env, raw, headers.get('telnyx-signature-ed25519') || '', headers.get('telnyx-timestamp') || '', now))) return { status: 401, body: { ok: false, error: 'bad-signature' } };
  const evId = String(ev.id || '').slice(0, 80), k = 'ccevt:' + evId;
  if (evId && await env.RATE.get(k).catch(() => null)) return { status: 200, body: { ok: true, dup: true } };
  let out; try { out = await handleInbound(env, ev, d); } catch (e) { return { status: 500, body: { ok: false, error: 'handler-failed' } }; }   /* 500 → Telnyx delivers it again */
  if (evId) await env.RATE.put(k, '1', { expirationTtl: 2 * 86400 }).catch(() => {});
  return { status: 200, body: { ok: true, ...out } };
}

/* ── §5 live calls, and listening in (Richard: "לשמוע בזמן אמת כל שיחה") ── */
export async function liveCalls(env) {
  const page = await env.RATE.list({ prefix: 'cclive:', limit: 100 }).catch(() => null), out = [];
  for (const k of (page && page.keys) || []) { const c = await getCall(env, k.name.slice('cclive:'.length)); if (c && !c.ended_at) out.push({ id: c.id, from: maskPhone(c.from), name: c.who.name || '', kind: c.who.kind, state: c.state, agent: (c.agent && c.agent.name) || '', since: c.created, bridged_at: c.bridged_at || 0 }); }
  return out.sort((a, b) => a.since - b.since);
}
/* rings `toPhone` and joins it to the call. d.mode 'monitor' (default): a silent listener, nobody on the call hears her.
   d.mode 'whisper' (29/12): the AGENT hears her, the customer does not. Telnyx Dial: supervise_call_control_id + supervisor_role
   (https://developers.telnyx.com/api-reference/call-commands/dial). Telnyx's own default is 'barge' (both sides hear), so the
   role is always sent and is only ever one of these two. The supervised leg is the agent's, never the customer's. */
export async function listenIn(env, id, toPhone, d = {}) {
  const role = d.mode === 'whisper' ? 'whisper' : 'monitor';
  const c = await getCall(env, id);
  if (!c || c.ended_at || !c.bridged_at || !c.agent || !c.agent.leg) return { ok: false, error: 'not-live', he: 'השיחה לא פעילה כרגע.' };
  if (!/^9725\d{8}$/.test(String(toPhone || ''))) return { ok: false, error: 'no-phone', he: 'אין לך מספר נייד רשום במוקד.' };
  const r = await tx(env, d, '/calls', { connection_id: env.TELNYX_CC_APP_ID, to: e164(toPhone), from: e164(env.CC_NUMBER), timeout_secs: 25, time_limit_secs: MAX_CALL_S,
    supervise_call_control_id: c.agent.leg, supervisor_role: role, client_state: stateOf(c.id, 's'), command_id: `${c.id}-s${role === 'whisper' ? 'w' : ''}${Math.floor((d.now ? d.now() : Date.now()) / 15000)}` });
  return r.ok ? { ok: true, mode: role, he: role === 'whisper' ? 'הטלפון שלך מצלצל. לענות כדי לדבר עם הנציגה. הלקוח לא שומע אותך.' : 'הטלפון שלך מצלצל. לענות כדי להאזין. אף אחד בשיחה לא שומע אותך.' } : { ok: false, error: 'carrier-refused', he: 'הספק לא חיבר את ההאזנה.', detail: `${r.status} ${r.detail || ''}`.trim() };
}
/* every 10 minutes: a call that ended and whose recording never arrived (15 minutes), or that never ended (3 hours), is written to the log */
export async function ccSweep(env, d = {}, now = Date.now()) {
  if (!env || !env.RATE) return 0;
  const page = await env.RATE.list({ prefix: 'cclive:', limit: 200 }).catch(() => null); let n = 0;
  for (const k of (page && page.keys) || []) {
    const c = await getCall(env, k.name.slice('cclive:'.length));
    if (!c || c.logged) { await env.RATE.delete(k.name).catch(() => {}); continue; }
    if (c.ended_at && now - c.ended_at > 15 * 60e3) { if (c.rec && c.rec.started && !c.rec.saved) c.rec.failed = c.rec.failed || 'no-recording-event'; await finalize(env, c, d, now); n++; }
    else if (!c.ended_at && now - c.created > 3 * 3600e3) { await endCall(env, c, d, now); if (!c.logged) { c.rec = { ...(c.rec || {}), failed: 'stale' }; await finalize(env, c, d, now); } n++; }
  }
  return n;
}
export const PROMPT_NAMES = PROMPTS;
