// node --test worker/test/cc-inbound.test.mjs — 24/12 an incoming call to the call centre (cc-inbound.js) against a fake carrier:
// the switch, the greeting, the ring order (last agent who talked first), the key press, the recording in a fake R2, the voicemail,
// a missed call, Shabbat, webhooks delivered twice, the stuck-call sweep, listening in. Fake names and numbers only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleInbound, tryInbound, orderAgents, plan, stateOf, readState, idOk, newId, liveCalls, listenIn, ccSweep } from '../cc-inbound.js';
import { ilDay } from '../cc.js';

const T = iso => Date.parse(iso);
const THU_NOON = T('2026-12-24T10:00:00Z'), THU_2000 = T('2026-12-24T18:00:00Z'), SAT = T('2026-12-26T10:00:00Z');
const CC = '972790000000', CALLER = '972521234567', A1 = '972501111111', A2 = '972502222222';
function kv(init = {}) { const m = new Map(Object.entries(init)), meta = new Map();
  return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v, o) => { m.set(k, v); if (o && o.metadata) meta.set(k, o.metadata); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name, metadata: meta.get(name) })), list_complete: true }) }; }
function r2() { const m = new Map(); return { m, put: async (k, v, o = {}) => { m.set(k, { v, o }); }, get: async k => (m.has(k) ? { body: m.get(k).v } : null), head: async k => (m.has(k) ? {} : null), delete: async k => { m.delete(k); } }; }
function world({ agents = [[A1, 'דנה בדיקה', 1]], on = true, now = THU_NOON, kvInit = {}, shabbat = false } = {}) {
  const init = { ...kvInit }; if (on) init['ccset:inbound'] = 'on';
  for (const [p, name, since] of agents) { init['caller:' + p] = JSON.stringify({ name, email: name === 'דנה בדיקה' ? 'dana@example.com' : 'noa@example.com', active: true }); if (since) init['callshift:' + p] = JSON.stringify({ in: THU_NOON - since * 60e3 }); }
  const env = { RATE: kv(init), AUDIT_R2: r2(), TELNYX_KEY: 'k', TELNYX_CC_APP_ID: 'app1', TELNYX_PUBLIC_KEY: 'pk', CC_NUMBER: '+' + CC, CC_AUDIO_BASE: 'https://x.test/cc-audio' };
  const w = { env, now, cmds: [], legs: 0, tasks: [], notes: [], posts: [], refuse: {} };
  w.d = { now: () => w.now, shabbatHold: () => shabbat, slackPost: async (_e, t) => { w.posts.push(t); }, alert: async (_e, a, t) => { w.posts.push(a + ':' + t); }, verify: async () => true,
    whoIs: async (_e, p) => (p === CALLER ? { kind: 'lead', name: 'ליד בדיקה' } : { kind: 'unknown', name: '' }),
    openTask: async (_e, t) => { w.tasks.push(t); return { id: 't1' }; }, leadNote: async (_e, p, text) => { w.notes.push([p, text]); },
    fetchRec: async () => new Response(new Uint8Array(2048).fill(7), { status: 200, headers: { 'content-type': 'audio/mpeg' } }), dropRecording: async () => true,
    tx: async (_e, path, body) => { const name = path === '/calls' ? 'dial' : path.split('/').pop(); w.cmds.push({ name, path, body });
      if (w.refuse[name]) return { ok: false, status: 422, detail: 'refused', data: null };
      return { ok: true, status: 200, data: name === 'dial' ? { call_control_id: 'agentleg' + (++w.legs) } : {} }; } };
  w.ev = (type, leg, extra = {}) => handleInbound(env, { id: 'e' + Math.random(), event_type: type, payload: { call_control_id: leg, ...extra } }, w.d);
  w.call = () => [...env.RATE.m.keys()].filter(k => k.startsWith('ccin:')).map(k => JSON.parse(env.RATE.m.get(k)))[0];
  w.names = () => w.cmds.map(c => c.name + (c.body && c.body.audio_url ? ':' + c.body.audio_url.split('/').pop().replace('.mp3', '') : ''));
  w.rows = () => [...env.RATE.m.keys()].filter(k => k.startsWith('stream:')).map(k => JSON.parse(env.RATE.m.get(k)));
  return w;
}
const start = async w => { const r = await w.ev('call.initiated', 'cleg', { direction: 'incoming', from: '+' + CALLER, to: '+' + CC }); return r; };
const cs = (w, leg, n, pb) => ({ client_state: stateOf(w.call().id, leg, n, pb) });

test('pure: ids, state, the ring order, the plan', () => {
  const id = newId(THU_NOON); assert.ok(idOk(id)); assert.deepEqual(readState(stateOf(id, 'a', 1, 'g')), { cc: id, leg: 'a', n: 1, pb: 'g' }); assert.equal(readState('junk'), null);
  const av = [{ phone: A1, since: 5 }, { phone: A2, since: 1 }];
  assert.deepEqual(orderAgents(av, null).map(a => a.phone), [A2, A1]);
  assert.deepEqual(orderAgents(av, A1).map(a => a.phone), [A1, A2]);
  assert.deepEqual(orderAgents(av, '972509999999').map(a => a.phone), [A2, A1]);
  assert.deepEqual(plan({ shabbat: true, open: true, agents: 2 }), { greet: 'closed_vm', ring: false, vmPrompt: '' });
  assert.deepEqual(plan({ shabbat: false, open: true, agents: 1 }), { greet: 'greet_open', ring: true, vmPrompt: 'no_agent' });
  assert.deepEqual(plan({ shabbat: false, open: false, agents: 1 }), { greet: 'greet_closed', ring: true, vmPrompt: 'no_agent_closed' });
  assert.deepEqual(plan({ shabbat: false, open: true, agents: 0 }), { greet: 'hello_no_agent', ring: false, vmPrompt: '' });
  assert.deepEqual(plan({ shabbat: false, open: false, agents: 0 }), { greet: 'hello_no_agent_closed', ring: false, vmPrompt: '' });
});
test('switch off: the call is rejected, nothing rings, no row', async () => {
  const w = world({ on: false }); const r = await start(w);
  assert.equal(r.did, 'rejected-off'); assert.deepEqual(w.names(), ['reject']); assert.equal(w.rows().length, 0);
});
test('a call to another number on the application is not ours', async () => {
  const w = world(); const r = await w.ev('call.initiated', 'x', { direction: 'incoming', from: '+' + CALLER, to: '+972555555555' });
  assert.equal(r.ignored, 'other-number'); assert.equal(w.cmds.length, 0);
});
test('inside the hours, an agent available: greeting → her phone rings → she presses a key → connected and recorded → one row, her clock, cclast', async () => {
  const w = world(); await start(w);
  assert.deepEqual(w.names(), ['answer']);
  await w.ev('call.answered', 'cleg', cs(w, 'c'));
  assert.deepEqual(w.names(), ['answer', 'playback_start:greet_open']);
  await w.ev('call.playback.ended', 'cleg', cs(w, 'c', null, 'g'));
  assert.deepEqual(w.names().slice(2), ['playback_start:ring', 'dial']);
  const dial = w.cmds.find(c => c.name === 'dial').body;
  assert.equal(dial.to, '+' + A1); assert.equal(dial.from, '+' + CC); assert.equal(dial.connection_id, 'app1'); assert.equal(dial.link_to, 'cleg');
  await w.ev('call.answered', 'agentleg1', cs(w, 'a', 0));
  const g = w.cmds.find(c => c.name === 'gather_using_audio');
  assert.ok(g && /whisper_lead\.mp3$/.test(g.body.audio_url), 'she hears that a lead is calling');
  assert.equal(w.cmds.some(c => c.name === 'bridge'), false, 'not connected before the key');
  w.now += 5000;
  await w.ev('call.gather.ended', 'agentleg1', { ...cs(w, 'a', 0), digits: '1' });
  const tail = w.names().slice(-3);
  assert.deepEqual(tail, ['playback_stop', 'bridge', 'record_start']);
  assert.equal(w.cmds.find(c => c.name === 'bridge').body.call_control_id, 'agentleg1');
  assert.equal(w.cmds.filter(c => c.name === 'record_start')[0].body.channels, 'dual');
  assert.equal(JSON.parse(w.env.RATE.m.get('cclast:' + CALLER)).phone, A1);
  assert.equal((await liveCalls(w.env)).length, 1);
  w.now += 125000;
  await w.ev('call.hangup', 'cleg', cs(w, 'c'));
  assert.equal(w.rows().length, 0, 'the row waits for the recording');
  await w.ev('call.recording.saved', 'cleg', { ...cs(w, 'c'), recording_urls: { mp3: 'https://x.test/r.mp3' }, call_leg_id: 'leg-1' });
  const rows = w.rows(); assert.equal(rows.length, 1);
  const row = rows[0];
  assert.equal(row.phone, CALLER); assert.equal(row.ok, true); assert.equal(row.area, 'דנה בדיקה');
  assert.equal(row.data.direction, 'inbound'); assert.equal(row.data.duration_s, 125); assert.equal(row.data.rep_email, 'dana@example.com'); assert.match(row.data.recording, /^\/rec\/in_/);
  assert.ok([...w.env.AUDIT_R2.m.keys()].some(k => k.startsWith('rec/in_')), 'the recording is in our archive');
  assert.deepEqual(JSON.parse(w.env.RATE.m.get(`cctalk:${A1}:${ilDay(w.now)}`)), { s: 125, n: 1 });
  assert.equal(w.tasks.length, 0); assert.equal((await liveCalls(w.env)).length, 0);
  await w.ev('call.recording.saved', 'cleg', { ...cs(w, 'c'), recording_urls: { mp3: 'https://x.test/r.mp3' } });
  assert.equal(w.rows().length, 1, 'a webhook delivered twice writes nothing twice');
});
test('the agent who last talked with the caller rings first; no key press (a voicemail box) moves to the next agent', async () => {
  const w = world({ agents: [[A1, 'דנה בדיקה', 5], [A2, 'נועה בדיקה', 60]], kvInit: { ['cclast:' + CALLER]: JSON.stringify({ phone: A1, name: 'דנה בדיקה' }) } });
  await start(w); await w.ev('call.answered', 'cleg', cs(w, 'c')); await w.ev('call.playback.ended', 'cleg', cs(w, 'c', null, 'g'));
  assert.equal(w.cmds.filter(c => c.name === 'dial')[0].body.to, '+' + A1, 'A2 is available longer, but A1 talked with this caller last');
  await w.ev('call.answered', 'agentleg1', cs(w, 'a', 0));
  await w.ev('call.gather.ended', 'agentleg1', { ...cs(w, 'a', 0), digits: '' });
  assert.equal(w.names().slice(-1)[0], 'hangup');
  await w.ev('call.hangup', 'agentleg1', cs(w, 'a', 0));
  assert.equal(w.cmds.filter(c => c.name === 'dial')[1].body.to, '+' + A2);
  assert.equal(w.cmds.some(c => c.name === 'bridge'), false);
});
test('nobody takes it: the "no agent" prompt, then a voicemail after the beep → file kept, one row, a task, a note on the lead', async () => {
  const w = world(); await start(w); await w.ev('call.answered', 'cleg', cs(w, 'c')); await w.ev('call.playback.ended', 'cleg', cs(w, 'c', null, 'g'));
  await w.ev('call.hangup', 'agentleg1', { ...cs(w, 'a', 0), hangup_cause: 'timeout' });
  assert.deepEqual(w.names().slice(-2), ['playback_stop', 'playback_start:no_agent']);
  await w.ev('call.playback.ended', 'cleg', cs(w, 'c', null, 'r'));
  assert.equal(w.cmds.some(c => c.name === 'record_start'), false, 'the stopped ring does not start the recording');
  await w.ev('call.playback.ended', 'cleg', cs(w, 'c', null, 'vm'));
  const rec = w.cmds.find(c => c.name === 'record_start').body;
  assert.equal(rec.play_beep, true); assert.equal(rec.channels, 'single'); assert.equal(rec.max_length, 120);
  w.now += 30000; await w.ev('call.hangup', 'cleg', cs(w, 'c'));
  await w.ev('call.recording.saved', 'cleg', { ...cs(w, 'c'), recording_urls: { mp3: 'https://x.test/v.mp3' } });
  const row = w.rows()[0];
  assert.equal(w.rows().length, 1); assert.equal(row.ok, false); assert.equal(row.data.answer, 'הודעה קולית'); assert.match(row.data.recording, /^\/rec\/in_/); assert.equal(row.area, 'מוקד');
  assert.equal(w.tasks.length, 1); assert.match(w.tasks[0].title, /לחזור אל ליד בדיקה · השאיר\/ה הודעה קולית במוקד/); assert.equal(w.tasks[0].assignee, '');
  assert.deepEqual(w.notes.map(n => n[0]), [CALLER]);
  assert.equal(w.env.RATE.m.has(`cctalk:${A1}:${ilDay(w.now)}`), false, 'no talk time for a call nobody took');
});
test('the voicemail task goes to the agent who last talked with the caller', async () => {
  const w = world({ agents: [[A1, 'דנה בדיקה', 0]], kvInit: { ['cclast:' + CALLER]: JSON.stringify({ phone: A1, name: 'דנה בדיקה' }) } });
  await start(w); await w.ev('call.answered', 'cleg', cs(w, 'c'));
  assert.deepEqual(w.names(), ['answer', 'playback_start:hello_no_agent'], 'her switch is off: nobody rings');
  await w.ev('call.playback.ended', 'cleg', cs(w, 'c', null, 'g'));
  await w.ev('call.hangup', 'cleg', cs(w, 'c')); await w.ev('call.recording.saved', 'cleg', { ...cs(w, 'c'), recording_urls: { mp3: 'https://x.test/v.mp3' } });
  assert.equal(w.tasks[0].assignee, 'dana@example.com'); assert.match(w.tasks[0].text, /דיבר\/ה לאחרונה עם דנה בדיקה/);
});
test('the caller hangs up while her phone rings: a missed call, a task, her leg is closed, a late answer is hung up', async () => {
  const w = world(); await start(w); await w.ev('call.answered', 'cleg', cs(w, 'c')); await w.ev('call.playback.ended', 'cleg', cs(w, 'c', null, 'g'));
  await w.ev('call.hangup', 'cleg', cs(w, 'c'));
  assert.ok(w.cmds.some(c => c.name === 'hangup' && c.path.includes('agentleg1')));
  const row = w.rows()[0]; assert.equal(row.data.answer, 'שיחה שלא נענתה'); assert.equal(row.data.recording, '');
  assert.match(w.tasks[0].title, /התקשר\/ה למוקד ולא נענה/);
  const before = w.cmds.length; const r = await w.ev('call.answered', 'agentleg1', cs(w, 'a', 0));
  assert.equal(r.did, 'late-answer-closed'); assert.equal(w.cmds.length, before + 1);
});
test('outside the hours: the hours are said; an agent with her switch on still gets the call; without one, the closed voicemail prompt', async () => {
  const w = world({ now: THU_2000 }); await start(w); await w.ev('call.answered', 'cleg', cs(w, 'c'));
  assert.equal(w.names()[1], 'playback_start:greet_closed');
  await w.ev('call.playback.ended', 'cleg', cs(w, 'c', null, 'g'));
  assert.ok(w.cmds.some(c => c.name === 'dial'));
  const w2 = world({ now: THU_2000, agents: [[A1, 'דנה בדיקה', 0]] }); await start(w2); await w2.ev('call.answered', 'cleg', cs(w2, 'c'));
  assert.deepEqual(w2.names(), ['answer', 'playback_start:hello_no_agent_closed']);
});
test('Shabbat: the closed message and a voicemail; no agent rings even with her switch on', async () => {
  const w = world({ now: SAT, shabbat: true }); await start(w); await w.ev('call.answered', 'cleg', cs(w, 'c'));
  assert.deepEqual(w.names(), ['answer', 'playback_start:closed_vm']);
  await w.ev('call.playback.ended', 'cleg', cs(w, 'c', null, 'g'));
  assert.equal(w.cmds.some(c => c.name === 'dial'), false); assert.ok(w.cmds.some(c => c.name === 'record_start'));
});
test('a prompt that cannot be played never stops the call', async () => {
  const w = world(); w.refuse.playback_start = true; await start(w); await w.ev('call.answered', 'cleg', cs(w, 'c'));
  assert.ok(w.cmds.some(c => c.name === 'dial'), 'the agent rings although the greeting failed');
});
test('the carrier refuses the agent leg: one quiet alert, then the voicemail', async () => {
  const w = world(); w.refuse.dial = true; await start(w); await w.ev('call.answered', 'cleg', cs(w, 'c')); await w.ev('call.playback.ended', 'cleg', cs(w, 'c', null, 'g'));
  assert.equal(w.posts.length, 1); assert.equal(w.names().slice(-1)[0], 'playback_start:no_agent');
});
test('the webhook door: not ours → null; a bad signature → 401; the same event twice → once', async () => {
  const w = world();
  assert.equal(await tryInbound(w.env, JSON.stringify({ data: { id: 'x', event_type: 'call.answered', payload: { call_control_id: 'zz', client_state: 'bm90b3Vycw==' } } }), new Headers(), w.d), null);
  const raw = JSON.stringify({ data: { id: 'ev1', event_type: 'call.initiated', payload: { call_control_id: 'cleg', direction: 'incoming', from: '+' + CALLER, to: '+' + CC } } });
  assert.equal((await tryInbound(w.env, raw, new Headers(), { ...w.d, verify: async () => false })).status, 401);
  const a = await tryInbound(w.env, raw, new Headers(), w.d); assert.equal(a.status, 200); assert.equal(a.body.did, 'answer');
  const b = await tryInbound(w.env, raw, new Headers(), w.d); assert.equal(b.body.dup, true); assert.equal(w.cmds.filter(c => c.name === 'answer').length, 1);
});
test('listening in: only on a connected call, rings the listener as a silent monitor of the agent leg', async () => {
  const w = world(); await start(w); await w.ev('call.answered', 'cleg', cs(w, 'c')); await w.ev('call.playback.ended', 'cleg', cs(w, 'c', null, 'g'));
  const id = w.call().id;
  assert.equal((await listenIn(w.env, id, '972503333333', w.d)).error, 'not-live');
  await w.ev('call.answered', 'agentleg1', cs(w, 'a', 0)); await w.ev('call.gather.ended', 'agentleg1', { ...cs(w, 'a', 0), digits: '5' });
  const r = await listenIn(w.env, id, '972503333333', w.d); assert.equal(r.ok, true);
  const d = w.cmds.filter(c => c.name === 'dial').pop().body;
  assert.equal(d.supervise_call_control_id, 'agentleg1'); assert.equal(d.supervisor_role, 'monitor'); assert.equal(d.to, '+972503333333');
  assert.equal((await listenIn(w.env, id, 'bad', w.d)).error, 'no-phone');
});
test('the sweep writes a call whose recording never arrived', async () => {
  const w = world(); await start(w); await w.ev('call.answered', 'cleg', cs(w, 'c')); await w.ev('call.playback.ended', 'cleg', cs(w, 'c', null, 'g'));
  await w.ev('call.answered', 'agentleg1', cs(w, 'a', 0)); await w.ev('call.gather.ended', 'agentleg1', { ...cs(w, 'a', 0), digits: '1' });
  w.now += 60000; await w.ev('call.hangup', 'agentleg1', cs(w, 'a', 0));
  assert.equal(w.rows().length, 0);
  assert.equal(await ccSweep(w.env, w.d, w.now + 5 * 60e3), 0);
  assert.equal(await ccSweep(w.env, w.d, w.now + 16 * 60e3), 1);
  assert.equal(w.rows().length, 1); assert.equal(w.rows()[0].data.recording, '');
});
