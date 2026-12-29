/* ============================================================================
   ishur.io · cc-board.js · the manager's page of the HUMAN call centre, "מוקד אנושי" (29/12/2026)
   ----------------------------------------------------------------------------
   Richard 29/12: "all the management of the human call centre there: listen to calls, recordings and
   transcripts, the connected numbers, who is in a call, who is available; who to route calls to; join
   with whisper, and listen live without whisper; how much talk time each one has".

   Everything here rides on POST /api/cc (cc.js handleCc), AFTER its manager gate: a signed-in person
   needs the role admin / dev / owner. boardAction() returns the answer, or null for an action that is
   not its own.

     board                    → tiles, one row per agent, the calls on the way, routing, numbers, switches   (READ)
     history {range}          → per agent: calls, answered, not answered, talk, average, longest             (READ)
                                range: today | week (7 days) | month (30 days)
     transcript {id}          → the kept transcript of one human call, or none                               (READ)
     routing {order, off}     → KV ccset:routing = {order: [phones], off: [phones]} (the page sends agent ids)
     set {name, on}           → KV ccset:whisper | ccset:transcribe = 'on' | 'off'   (both default OFF)
     supervise {id, mode}     → rings the manager's OWN phone (her caller:<phone> record) and joins the live call:
                                mode 'monitor' = silent, 'whisper' = only the agent hears her (needs ccset:whisper on)
     transcribe {id}          → transcribes ONE kept recording now, only while ccset:transcribe is on

   Nothing here turns anything on, dials a customer or sends a message. The page never gets a phone
   number of an agent in full, nor a leg id: an agent is named by aid (a short hash of her phone).

   State of an agent, from what already exists (no new "break" store):
     call       a conversation is up: an incoming call bridged to her (ccin, cclive), or her recorded
                outgoing call (repbusy:<email> → repcall) after the customer answered
     ringing    her phone rings for an incoming call / she is waiting for the customer to answer
     available  her switch is on (callshift:<phone>, cc.js)
     break      she turned herself off today, inside the answer hours (ccoff:<phone>, written by cc.js)
     off        everything else

   Numbers per day: cctalk:<phone>:<day> {s, n} (talk seconds, conversations: the SAME key her own bar and
   her pay read) and ccstat:<phone>:<day> {miss, max, last}; ccmiss:<day> {n} = incoming calls nobody took.

   Transcripts: nothing in the stack transcribed audio before (Retell hands Shir's over ready-made). The step
   here uses the Worker's own AI binding (env.AI, model TRANSCRIBE_MODEL), one recording per press, and is
   refused while the switch is off. The text is kept beside the recording: KV cctr:<id>, R2 rec-tr/<id>.json.
   §1 pure · §2 reads · §3 actions
   ========================================================================== */
import { ilDay, inHours, maskPhone } from './cc.js';
import { inboundOn, configured, listenIn, readRouting } from './cc-inbound.js';
import { PROVIDERS, switchOn } from './rep-calls.js';

const pj = v => { try { return JSON.parse(v); } catch { return null; } };
export const TRANSCRIBE_MODEL = '@cf/openai/whisper-large-v3-turbo';
export const TRANSCRIBE_MAX_BYTES = 15 * 1024 * 1024;
export const RANGE_DAYS = { today: 1, week: 7, month: 30 };
const RANK = { call: 0, ringing: 1, available: 2, break: 3, off: 4 };
const WAIT_HE = { 'new': 'נכנסת', greeting: 'שומע/ת את הפתיח', ringing: 'מחכה לנציגה', confirm: 'מחכה לנציגה', voicemail: 'משאיר/ה הודעה' };
const KIND_HE = { client: 'לקוח', lead: 'ליד', unknown: 'מספר לא מוכר' };

/* ── §1 pure ─────────────────────────────────────────────────────────────── */
export async function aidOf(phone) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('ccagent|' + phone)));
  return [...h.slice(0, 6)].map(x => x.toString(16).padStart(2, '0')).join('');
}
/* the Israel days of a range, newest first */
export function daysOf(range, now = Date.now()) {
  const n = RANGE_DAYS[range] || 1, out = [];
  for (let i = 0; i < n; i++) { const d = ilDay(now - i * 86400e3); if (!out.includes(d)) out.push(d); }
  return out;
}
/* one agent's state. x: {open, off, inb (her incoming call), out (her outgoing call)} */
export function agentState(x, now = Date.now()) {
  if (x.inb && x.inb.state === 'bridged' && x.inb.bridged_at) return { state: 'call', since: x.inb.bridged_at };
  if (x.out && x.out.bridged_at) return { state: 'call', since: x.out.bridged_at };
  if (x.inb) return { state: 'ringing', since: (x.inb.agent && x.inb.agent.rung_at) || x.inb.created };
  if (x.out) return { state: 'ringing', since: x.out.created };
  if (x.open && x.open.in) return { state: 'available', since: Number(x.open.in) };
  if (x.off && x.off.at && inHours(now) && ilDay(x.off.at) === ilDay(now)) return { state: 'break', since: Number(x.off.at) };
  return { state: 'off', since: 0 };
}
export function sumDays(talkDays, statDays) {
  let s = 0, n = 0, miss = 0, max = 0, last = 0;
  for (const v of talkDays) { s += Number(v && v.s) || 0; n += Number(v && v.n) || 0; }
  for (const v of statDays) { miss += Number(v && v.miss) || 0; max = Math.max(max, Number(v && v.max) || 0); last = Math.max(last, Number(v && v.last) || 0); }
  return { calls: n + miss, answered: n, missed: miss, talk_s: s, avg_s: n ? Math.round(s / n) : 0, max_s: max, last };
}
/* the routing list the page shows: the manager's order first, then the rest by name */
export function routingRows(agents, routing) {
  const ord = (routing && routing.order) || [], off = new Set((routing && routing.off) || []);
  const pos = p => { const i = ord.indexOf(p); return i < 0 ? 1e6 : i; };
  return agents.slice().sort((a, b) => (pos(a.phone) - pos(b.phone)) || a.name.localeCompare(b.name, 'he')).map(a => ({ aid: a.aid, name: a.name, on: !off.has(a.phone), available: !!a.available }));
}
const localNum = p => { const d = String(p || '').replace(/\D/g, ''); if (!d) return ''; const l = d.startsWith('972') ? '0' + d.slice(3) : d; return l.length === 10 ? l.slice(0, 3) + '-' + l.slice(3, 6) + '-' + l.slice(6) : l.length === 9 ? l.slice(0, 2) + '-' + l.slice(2, 5) + '-' + l.slice(5) : l; };

/* ── §2 reads ────────────────────────────────────────────────────────────── */
export async function roster(env) {
  const page = await env.RATE.list({ prefix: 'caller:', limit: 1000 }).catch(() => null), out = [];
  for (const k of (page && page.keys) || []) {
    const phone = k.name.slice('caller:'.length), rec = pj(await env.RATE.get(k.name).catch(() => null));
    if (rec && rec.name && rec.active !== false && /^9725\d{8}$/.test(phone)) out.push({ phone, aid: await aidOf(phone), name: String(rec.name).slice(0, 40), email: String(rec.email || '').trim().toLowerCase() });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'he'));
}
async function liveInbound(env) {
  const page = await env.RATE.list({ prefix: 'cclive:', limit: 100 }).catch(() => null), out = [];
  for (const k of (page && page.keys) || []) { const c = pj(await env.RATE.get('ccin:' + k.name.slice('cclive:'.length)).catch(() => null)); if (c && !c.ended_at) out.push(c); }
  return out;
}
async function liveOutbound(env, email, now) {
  if (!email) return null;
  const id = await env.RATE.get('repbusy:' + email).catch(() => null); if (!id || !/^rep_[a-z0-9_]{8,40}$/.test(id)) return null;
  const c = pj(await env.RATE.get('repcall:' + id).catch(() => null));
  return c && !c.ended_at && now - c.created < 3 * 3600e3 ? c : null;
}
const flag = async (env, name) => (await env.RATE.get('ccset:' + name).catch(() => null)) === 'on';

export async function board(env, x = {}) {
  const now = x.now || Date.now(), day = ilDay(now), d = x.d || {};
  const [people, inb, routing, whisper, transcribe, missRec] = await Promise.all([roster(env), liveInbound(env), readRouting(env), flag(env, 'whisper'), flag(env, 'transcribe'), env.RATE.get('ccmiss:' + day).catch(() => null)]);
  const agents = await Promise.all(people.map(async a => {
    const [open, off, t, st, out] = await Promise.all([env.RATE.get('callshift:' + a.phone).catch(() => null), env.RATE.get('ccoff:' + a.phone).catch(() => null),
      env.RATE.get(`cctalk:${a.phone}:${day}`).catch(() => null), env.RATE.get(`ccstat:${a.phone}:${day}`).catch(() => null), liveOutbound(env, a.email, now)]);
    const mine = inb.find(c => c.agent && c.agent.phone === a.phone && (c.state === 'bridged' || c.state === 'ringing' || c.state === 'confirm')) || null;
    const s = agentState({ open: pj(open), off: pj(off), inb: mine, out }, now), sum = sumDays([pj(t)], [pj(st)]);
    const prov = out ? ({ ...PROVIDERS, ...(d.providers || {}) })[out.provider] : null;
    const call = s.state !== 'call' && s.state !== 'ringing' ? null
      : mine ? { id: mine.id, dir: 'in', who: mine.who.name || KIND_HE[mine.who.kind] || KIND_HE.unknown, can_join: s.state === 'call' && !!(mine.agent && mine.agent.leg) }
      : { id: out.id, dir: 'out', who: (out.ref && out.ref.name) || (out.kind === 'client' ? 'לקוח' : 'ליד'), can_join: s.state === 'call' && !!out.rep_leg && !!(prov && prov.supervise) };
    return { phone: a.phone, aid: a.aid, name: a.name, state: s.state, since: s.since, available: !!(pj(open) || {}).in, calls: sum.calls, answered: sum.answered, talk_s: sum.talk_s, last: sum.last, call };
  }));
  agents.sort((a, b) => (RANK[a.state] - RANK[b.state]) || a.name.localeCompare(b.name, 'he'));
  const waiting = inb.filter(c => c.state !== 'bridged').map(c => ({ who: c.who.name || KIND_HE[c.who.kind] || KIND_HE.unknown, state: WAIT_HE[c.state] || 'בדרך', since: c.created })).sort((a, b) => a.since - b.since);
  const [inOn, outOn] = await Promise.all([inboundOn(env), switchOn(env).catch(() => false)]);
  const prov = PROVIDERS[String(env.REP_CALLS_PROVIDER || 'telnyx')], outReady = !!(env.REP_CALLS_FROM && prov && !prov.missing(env).length);
  return { ok: true, at: now, in_hours: inHours(now),
    tiles: { connected: agents.filter(a => a.available).length, in_call: agents.filter(a => a.state === 'call').length, calls: agents.reduce((n, a) => n + a.answered, 0), talk_s: agents.reduce((n, a) => n + a.talk_s, 0), missed: Number((pj(missRec) || {}).n) || 0 },
    agents: agents.map(({ phone, available, answered, ...a }) => a),
    waiting,
    routing: routingRows(agents, routing),
    numbers: { inbound: { number: localNum(env.CC_NUMBER), ready: configured(env), on: inOn }, outbound: { number: localNum(env.REP_CALLS_FROM), ready: outReady, on: !!outOn },
      agents: people.map(a => ({ name: a.name, phone: maskPhone(a.phone) })) },
    switches: { whisper, transcribe, transcribe_ready: !!(env.AI && env.AI.run) },
    me: { can_join: !!(x.agent && x.agent.phone) } };
}

/* one agent's days of a key family, by month prefix; a key written before the metadata existed is read by key */
async function daysMap(env, family, phone, months) {
  const out = {};
  for (const m of months) {
    const page = await env.RATE.list({ prefix: `${family}:${phone}:${m}`, limit: 100 }).catch(() => null);
    await Promise.all(((page && page.keys) || []).map(async k => { out[k.name.split(':')[2]] = k.metadata || pj(await env.RATE.get(k.name).catch(() => null)); }));
  }
  return out;
}
export async function history(env, range, now = Date.now()) {
  const r = RANGE_DAYS[range] ? range : 'today', days = daysOf(r, now), today = ilDay(now), months = [...new Set(days.map(x => x.slice(0, 7)))];
  const rows = await Promise.all((await roster(env)).map(async a => {
    const [tm, sm] = r === 'today' ? [{}, {}] : await Promise.all([daysMap(env, 'cctalk', a.phone, months), daysMap(env, 'ccstat', a.phone, months)]);
    /* today is always read by key: a list can lag behind its own writes */
    tm[today] = pj(await env.RATE.get(`cctalk:${a.phone}:${today}`).catch(() => null)); sm[today] = pj(await env.RATE.get(`ccstat:${a.phone}:${today}`).catch(() => null));
    const { last, ...sum } = sumDays(days.map(x => tm[x]), days.map(x => sm[x]));
    return { name: a.name, ...sum };
  }));
  rows.sort((a, b) => (b.talk_s - a.talk_s) || (b.calls - a.calls) || a.name.localeCompare(b.name, 'he'));
  return { ok: true, range: r, from: days[days.length - 1], to: days[0], rows,
    total: rows.reduce((t, x) => ({ calls: t.calls + x.calls, answered: t.answered + x.answered, missed: t.missed + x.missed, talk_s: t.talk_s + x.talk_s }), { calls: 0, answered: 0, missed: 0, talk_s: 0 }) };
}

const callIdOk = id => /^(in|rep)_[a-z0-9]{6,12}_[0-9a-f]{12}$/.test(String(id || ''));
export async function transcriptOf(env, id) {
  if (!callIdOk(id)) return { ok: false, error: 'bad-id' };
  const t = pj(await env.RATE.get('cctr:' + id).catch(() => null)), meta = pj(await env.RATE.get('recmeta:' + id).catch(() => null));
  return { ok: true, id, text: (t && t.text) || '', at: (t && t.at) || 0, has_recording: !!(meta && Number(meta.bytes) > 0), can_make: (await flag(env, 'transcribe')) && !!(env.AI && env.AI.run) && !!(meta && Number(meta.bytes) > 0) };
}

/* ── §3 actions ──────────────────────────────────────────────────────────── */
function toB64(buf) { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
/* ONE recording → text. The switch is read here, fresh: off = nothing is fetched and no model runs. */
export async function transcribe(env, id, d = {}, now = Date.now()) {
  if (!callIdOk(id)) return { ok: false, error: 'bad-id', he: 'השיחה לא נמצאה.' };
  if (!(await flag(env, 'transcribe'))) return { ok: false, error: 'switched-off', he: 'התמלול כבוי. מדליקים אותו בהגדרות למטה.' };
  const had = pj(await env.RATE.get('cctr:' + id).catch(() => null)); if (had && had.text) return { ok: true, id, text: had.text, at: had.at, existed: true };
  const run = d.transcribeAudio || (env.AI && env.AI.run ? async (e, b64) => { const r = await e.AI.run(TRANSCRIBE_MODEL, { audio: b64, language: 'he', task: 'transcribe', vad_filter: true }); return (r && r.text) || ''; } : null);
  if (!run) return { ok: false, error: 'no-model', he: 'אין כרגע שירות תמלול מחובר.' };
  let buf = null;
  if (env.AUDIT_R2) { const o = await env.AUDIT_R2.get('rec/' + id).catch(() => null); if (o) buf = await o.arrayBuffer(); }
  if (!buf) buf = await env.RATE.get('rec:' + id, 'arrayBuffer').catch(() => null);
  if (!buf || !buf.byteLength) return { ok: false, error: 'no-recording', he: 'אין הקלטה לשיחה הזו.' };
  if (buf.byteLength > TRANSCRIBE_MAX_BYTES) return { ok: false, error: 'too-long', he: 'השיחה ארוכה מדי לתמלול אוטומטי.' };
  let text = ''; try { text = String(await run(env, toB64(buf), id) || '').trim().slice(0, 20000); } catch { return { ok: false, error: 'model-failed', he: 'התמלול לא הצליח. אפשר לנסות שוב.' }; }
  if (!text) return { ok: false, error: 'empty', he: 'לא זוהה דיבור בהקלטה.' };
  const rec = { text, at: now, model: d.transcribeAudio ? 'injected' : TRANSCRIBE_MODEL };
  await env.RATE.put('cctr:' + id, JSON.stringify(rec), { expirationTtl: 400 * 86400 });
  if (env.AUDIT_R2) await env.AUDIT_R2.put('rec-tr/' + id + '.json', JSON.stringify({ call_id: id, ...rec }), { httpMetadata: { contentType: 'application/json' } }).catch(() => {});
  return { ok: true, changed: true, id, text, at: now };
}
/* rings the manager's own phone and joins a live call. mode is only ever 'monitor' or 'whisper'. */
export async function supervise(env, id, toPhone, mode, d = {}, now = Date.now()) {
  if (mode !== 'monitor' && mode !== 'whisper') return { ok: false, error: 'bad-mode', he: 'פעולה לא מוכרת.' };
  if (mode === 'whisper' && !(await flag(env, 'whisper'))) return { ok: false, error: 'whisper-off', he: 'הלחישה כבויה. מדליקים אותה בהגדרות למטה.' };
  if (!/^9725\d{8}$/.test(String(toPhone || ''))) return { ok: false, error: 'no-phone', he: 'אין לך מספר נייד רשום במוקד. להוסיף אותו בעמוד "מוקד".' };
  const say = mode === 'whisper' ? 'הטלפון שלך מצלצל. לענות כדי לדבר עם הנציגה. הלקוח לא שומע אותך.' : 'הטלפון שלך מצלצל. לענות כדי להאזין. אף אחד בשיחה לא שומע אותך.';
  if (/^in_/.test(String(id || ''))) return (d.listenIn || listenIn)(env, id, toPhone, { ...d, mode, now: () => now });
  if (!/^rep_[a-z0-9]{6,12}_[0-9a-f]{12}$/.test(String(id || ''))) return { ok: false, error: 'not-live', he: 'השיחה לא פעילה כרגע.' };
  const c = pj(await env.RATE.get('repcall:' + id).catch(() => null));
  if (!c || c.ended_at || !c.bridged_at || !c.rep_leg) return { ok: false, error: 'not-live', he: 'השיחה לא פעילה כרגע.' };
  if (c.rep && c.rep.phone === toPhone) return { ok: false, error: 'own-call', he: 'זו השיחה שלך.' };
  const prov = ({ ...PROVIDERS, ...(d.providers || {}) })[c.provider];
  if (!prov || !prov.supervise) return { ok: false, error: 'not-supported', he: 'אי אפשר להצטרף לשיחה הזו.' };
  const r = await prov.supervise(env, { id: c.id, to: '+' + toPhone, from: c.from, leg: c.rep_leg, role: mode, bucket: Math.floor(now / 15000) });
  return r.ok ? { ok: true, mode, he: say } : { ok: false, error: 'carrier-refused', he: 'הספק לא חיבר את ההאזנה.', detail: `${r.status || ''} ${r.detail || ''}`.trim() };
}

export const BOARD_ACTIONS = ['board', 'history', 'transcript', 'routing', 'set', 'supervise', 'transcribe'];
/* x: {agent (the signed-in person's caller record or null), who (her e-mail or ''), now, d (handleCc's deps)} */
export async function boardAction(env, action, b = {}, x = {}) {
  if (!BOARD_ACTIONS.includes(action)) return null;
  const now = x.now || Date.now(), d = x.d || {};
  if (action === 'board') return board(env, x);
  if (action === 'history') return history(env, String(b.range || 'today'), now);
  if (action === 'transcript') return transcriptOf(env, String(b.id || ''));
  if (action === 'routing') {
    const people = await roster(env), byAid = Object.fromEntries(people.map(a => [a.aid, a.phone]));
    const pick = v => [...new Set((Array.isArray(v) ? v : []).map(a => byAid[String(a)]).filter(Boolean))];
    const rec = { order: pick(b.order), off: pick(b.off), at: now, by: x.who || 'admin' };
    await env.RATE.put('ccset:routing', JSON.stringify(rec));
    return { ok: true, changed: true, routing: routingRows(people.map(a => ({ ...a, available: false })), rec).map(({ available, ...r }) => r) };
  }
  if (action === 'set') {
    const name = String(b.name || ''); if (name !== 'whisper' && name !== 'transcribe') return { ok: false, error: 'bad-name' };
    const on = b.on === true; await env.RATE.put('ccset:' + name, on ? 'on' : 'off');
    return { ok: true, changed: true, name, on };
  }
  if (action === 'supervise') {
    const mode = String(b.mode || 'monitor');
    const r = await supervise(env, String(b.id || ''), x.agent && x.agent.phone, mode, d, now);
    if (d.logEvent) await d.logEvent(env, { area: 'מוקד', action: `${(x.agent && x.agent.name) || x.who || 'מנהל'} ביקש/ה ${mode === 'whisper' ? 'ללחוש לנציגה בשיחה חיה' : 'להאזין לשיחה חיה'}`, ok: !!r.ok, review: true, detail: String(b.id || '') }).catch(() => {});
    return r;
  }
  if (action === 'transcribe') return transcribe(env, String(b.id || ''), d, now);
  return null;
}
