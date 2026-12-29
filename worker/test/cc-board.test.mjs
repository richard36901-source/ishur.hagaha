// node --test worker/test/cc-board.test.mjs — 29/12 the manager's page of the human call centre (cc-board.js):
// the board for all agents, listen / whisper, routing, history and the transcript step. Fake names and numbers only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { board, history, boardAction, supervise, transcribe, transcriptOf, agentState, sumDays, daysOf, aidOf, routingRows, TRANSCRIBE_MAX_BYTES } from '../cc-board.js';
import { handleCc, addTalk, addStat, ilDay } from '../cc.js';
import { handleInbound, orderAgents, stateOf, listenIn } from '../cc-inbound.js';
import { telnyx } from '../rep-provider-telnyx.js';
import { okJson, deny, isAdmin } from '../lib.js';

const A1 = '972500000011', A2 = '972500000012', A3 = '972500000013', BOSS = '972500000099', CALLER = '972500000555', CC = '972790000000';
const THU_NOON = Date.parse('2026-12-24T10:00:00Z');   /* Thursday 12:00 in Israel: inside the answer hours */
const J = JSON.stringify;
function kv(init = {}) { const m = new Map(Object.entries(init)), meta = new Map();
  return { m, get: async (k, t) => (m.has(k) ? (t === 'arrayBuffer' ? m.get(k) : m.get(k)) : null), put: async (k, v, o) => { m.set(k, v); if (o && o.metadata) meta.set(k, o.metadata); }, delete: async k => { m.delete(k); meta.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name, metadata: meta.get(name) })), list_complete: true }) }; }
function r2() { const m = new Map(); return { m, put: async (k, v) => { m.set(k, v); }, get: async k => (m.has(k) ? { arrayBuffer: async () => m.get(k) } : null) }; }
const people = { ['caller:' + A1]: J({ name: 'דנה בדיקה', email: 'dana@example.test', active: true }), ['caller:' + A2]: J({ name: 'מאיה בדיקה', email: 'maya@example.test', active: true }), ['caller:' + A3]: J({ name: 'נועה בדיקה', email: 'noa@example.test', active: true }) };
const mkEnv = (init = {}, extra = {}) => ({ RATE: kv({ ...people, ...init }), ADMIN_KEY: 'k', ...extra });
const inCall = (id, phone, o = {}) => ({ id, created: THU_NOON - 200e3, from: CALLER, state: 'bridged', bridged_at: THU_NOON - 133e3, who: { kind: 'lead', name: 'ליד בדיקה' }, agent: { phone, name: 'x', leg: 'agentleg1' }, agents: [], ai: 0, steps: {}, ...o });
const IN_ID = 'in_abcdef12_0123456789ab', REP_ID = 'rep_abcdef12_0123456789ab';
const repCall = (o = {}) => ({ id: REP_ID, provider: 'telnyx', created: THU_NOON - 100e3, bridged_at: THU_NOON - 60e3, from: '+972770000000', to: CALLER, kind: 'lead', rep: { email: 'maya@example.test', name: 'מאיה בדיקה', phone: A2 }, ref: { name: 'ליד שני' }, rep_leg: 'repleg1', cust_leg: 'custleg1', steps: {}, ...o });

test('an empty store: the board, the history and the routing list answer calmly', async () => {
  const env = { RATE: kv(), ADMIN_KEY: 'k' };
  const b = await board(env, { now: THU_NOON });
  assert.equal(b.ok, true); assert.deepEqual(b.agents, []); assert.deepEqual(b.waiting, []); assert.deepEqual(b.routing, []);
  assert.deepEqual(b.tiles, { connected: 0, in_call: 0, calls: 0, talk_s: 0, missed: 0 });
  assert.deepEqual(b.numbers.inbound, { number: '', ready: false, on: false }); assert.equal(b.numbers.outbound.on, false);
  assert.deepEqual(b.switches, { whisper: false, transcribe: false, transcribe_ready: false });
  const h = await history(env, 'month', THU_NOON); assert.deepEqual(h.rows, []); assert.equal(h.total.calls, 0);
});
test('the board: every agent, in a call first (incoming AND outgoing), then available, then the rest; no phone or leg leaves', async () => {
  const day = ilDay(THU_NOON);
  const env = mkEnv({ ['callshift:' + A1]: J({ in: THU_NOON - 3600e3 }), ['callshift:' + A3]: J({ in: THU_NOON - 1800e3 }), ['cclive:' + IN_ID]: '1', ['ccin:' + IN_ID]: J(inCall(IN_ID, A3)),
    'repbusy:maya@example.test': REP_ID, ['repcall:' + REP_ID]: J(repCall()), [`cctalk:${A1}:${day}`]: J({ s: 300, n: 2 }), [`ccstat:${A1}:${day}`]: J({ miss: 1, max: 200, last: THU_NOON - 600e3 }), ['ccmiss:' + day]: J({ n: 3 }) });
  const b = await board(env, { now: THU_NOON, agent: { phone: BOSS } });
  assert.deepEqual(b.agents.map(a => [a.name, a.state]), [['מאיה בדיקה', 'call'], ['נועה בדיקה', 'call'], ['דנה בדיקה', 'available']]);
  const maya = b.agents[0], noa = b.agents[1], dana = b.agents[2];
  assert.deepEqual(maya.call, { id: REP_ID, dir: 'out', who: 'ליד שני', can_join: true }); assert.equal(maya.since, THU_NOON - 60e3);
  assert.deepEqual(noa.call, { id: IN_ID, dir: 'in', who: 'ליד בדיקה', can_join: true }); assert.equal(noa.since, THU_NOON - 133e3);
  assert.equal(dana.calls, 3); assert.equal(dana.talk_s, 300); assert.equal(dana.last, THU_NOON - 600e3); assert.equal(dana.since, THU_NOON - 3600e3);
  assert.deepEqual(b.tiles, { connected: 2, in_call: 2, calls: 2, talk_s: 300, missed: 3 });
  assert.equal(b.me.can_join, true);
  const text = J(b); for (const secret of [A1, A2, A3, 'agentleg1', 'repleg1', 'custleg1', CALLER]) assert.ok(!text.includes(secret), secret + ' must not reach the page');
});
test('states: ringing, break (turned herself off today inside the hours), off; a stale outgoing call is not a call', async () => {
  assert.deepEqual(agentState({ inb: inCall(IN_ID, A1, { state: 'ringing', bridged_at: 0, agent: { phone: A1, rung_at: 5 } }) }, THU_NOON), { state: 'ringing', since: 5 });
  assert.deepEqual(agentState({ out: repCall({ bridged_at: 0 }) }, THU_NOON), { state: 'ringing', since: THU_NOON - 100e3 });
  assert.deepEqual(agentState({ off: { at: THU_NOON - 60e3 } }, THU_NOON), { state: 'break', since: THU_NOON - 60e3 });
  assert.equal(agentState({ off: { at: THU_NOON - 60e3 } }, THU_NOON + 8 * 3600e3).state, 'off', 'after the answer hours it is not a break');
  assert.equal(agentState({ off: { at: THU_NOON - 86400e3 } }, THU_NOON).state, 'off', 'yesterday is not a break');
  assert.equal(agentState({}, THU_NOON).state, 'off');
  const env = mkEnv({ 'repbusy:maya@example.test': REP_ID, ['repcall:' + REP_ID]: J(repCall({ created: THU_NOON - 4 * 3600e3 })) });
  assert.equal((await board(env, { now: THU_NOON })).agents.find(a => a.name === 'מאיה בדיקה').state, 'off');
  const env2 = mkEnv({ 'repbusy:maya@example.test': REP_ID, ['repcall:' + REP_ID]: J(repCall({ ended_at: THU_NOON - 5 })) });
  assert.equal((await board(env2, { now: THU_NOON })).tiles.in_call, 0);
});
test('a call still on its way (nobody connected yet) is listed as waiting, without a number', async () => {
  const env = mkEnv({ ['cclive:' + IN_ID]: '1', ['ccin:' + IN_ID]: J(inCall(IN_ID, A1, { state: 'greeting', bridged_at: 0, agent: null, who: { kind: 'unknown', name: '' } })) });
  const b = await board(env, { now: THU_NOON });
  assert.deepEqual(b.waiting, [{ who: 'מספר לא מוכר', state: 'שומע/ת את הפתיח', since: THU_NOON - 200e3 }]); assert.equal(b.tiles.in_call, 0);
});
test('avail off writes ccoff (the break), avail on removes it', async () => {
  const env = mkEnv({ 'user:dana@example.test': J({ email: 'dana@example.test', role: 'staff', active: true }) });
  const d = { okJson, deny, isAdmin, now: () => THU_NOON };
  const call = on => handleCc(new Request('https://x/api/cc', { method: 'POST', headers: { 'x-ishur-user': 'dana@example.test' }, body: J({ admin_key: 'k', action: 'avail', on }) }), env, '', d);
  await call(true); assert.equal(env.RATE.m.has('ccoff:' + A1), false);
  await call(false); assert.equal(JSON.parse(env.RATE.m.get('ccoff:' + A1)).at, THU_NOON);
  assert.equal((await board(env, { now: THU_NOON + 60e3 })).agents.find(a => a.name === 'דנה בדיקה').state, 'break');
  await call(true); assert.equal(env.RATE.m.has('ccoff:' + A1), false);
});

/* ── listen and whisper ── */
test('supervise: the role is only ever monitor or whisper, and whisper is refused by the Worker while its switch is off', async () => {
  const env = mkEnv({ ['ccin:' + IN_ID]: J(inCall(IN_ID, A1)) }, { TELNYX_CC_APP_ID: 'app1', CC_NUMBER: '+' + CC });
  const cmds = [], d = { tx: async (_e, path, body) => { cmds.push(body); return { ok: true, status: 200, data: { call_control_id: 'sup1' } }; } };
  for (const bad of ['barge', '', 'BARGE', 'whisper ', undefined]) assert.equal((await supervise(env, IN_ID, BOSS, bad, d, THU_NOON)).error, 'bad-mode');
  assert.equal((await supervise(env, IN_ID, BOSS, 'whisper', d, THU_NOON)).error, 'whisper-off'); assert.equal(cmds.length, 0, 'nothing was dialled');
  assert.equal((await supervise(env, IN_ID, '', 'monitor', d, THU_NOON)).error, 'no-phone');
  const m = await supervise(env, IN_ID, BOSS, 'monitor', d, THU_NOON); assert.equal(m.ok, true);
  assert.equal(cmds[0].supervisor_role, 'monitor'); assert.equal(cmds[0].supervise_call_control_id, 'agentleg1'); assert.equal(cmds[0].to, '+' + BOSS);
  await env.RATE.put('ccset:whisper', 'on');
  const w = await supervise(env, IN_ID, BOSS, 'whisper', d, THU_NOON); assert.equal(w.ok, true); assert.match(w.he, /הלקוח לא שומע/);
  assert.equal(cmds[1].supervisor_role, 'whisper'); assert.equal(cmds[1].supervise_call_control_id, 'agentleg1', 'the AGENT leg is supervised, never the customer');
  assert.notEqual(cmds[0].command_id, cmds[1].command_id, 'a whisper right after a listen is its own command');
  /* listenIn itself: anything that is not "whisper" is a silent monitor */
  await listenIn(env, IN_ID, BOSS, { ...d, mode: 'barge' }); assert.equal(cmds[2].supervisor_role, 'monitor');
});
test('supervise an OUTGOING recorded call: the rep leg, the call\'s own caller id, no client_state; not on a call that is not connected', async () => {
  const env = mkEnv({ ['repcall:' + REP_ID]: J(repCall()), 'ccset:whisper': 'on' }, { TELNYX_KEY: 'tk', TELNYX_CC_APP_ID: 'app1' });
  const real = globalThis.fetch, sent = [];
  globalThis.fetch = async (u, init) => { sent.push({ u: String(u), body: JSON.parse(init.body) }); return new Response(J({ data: { call_control_id: 'sup2' } }), { status: 200 }); };
  try {
    const r = await supervise(env, REP_ID, BOSS, 'whisper', {}, THU_NOON); assert.equal(r.ok, true);
    const b = sent[0].body; assert.match(sent[0].u, /\/v2\/calls$/);
    assert.equal(b.supervise_call_control_id, 'repleg1'); assert.equal(b.supervisor_role, 'whisper'); assert.equal(b.from, '+972770000000'); assert.equal(b.to, '+' + BOSS); assert.equal(b.client_state, undefined);
    await supervise(env, REP_ID, BOSS, 'monitor', {}, THU_NOON); assert.equal(sent[1].body.supervisor_role, 'monitor');
    assert.equal((await supervise(env, REP_ID, A2, 'monitor', {}, THU_NOON)).error, 'own-call');
    await env.RATE.put('repcall:' + REP_ID, J(repCall({ bridged_at: 0 }))); assert.equal((await supervise(env, REP_ID, BOSS, 'monitor', {}, THU_NOON)).error, 'not-live');
    await env.RATE.put('repcall:' + REP_ID, J(repCall({ ended_at: 1 }))); assert.equal((await supervise(env, REP_ID, BOSS, 'monitor', {}, THU_NOON)).error, 'not-live');
    assert.equal(sent.length, 2);
  } finally { globalThis.fetch = real; }
});
test('the supervisor\'s own leg never touches the call: its webhooks are ignored (incoming and outgoing)', async () => {
  const env = mkEnv({ ['ccin:' + IN_ID]: J(inCall(IN_ID, A1)), ['cclive:' + IN_ID]: '1' }, { CC_NUMBER: '+' + CC });
  const before = env.RATE.m.get('ccin:' + IN_ID);
  for (const t of ['call.answered', 'call.hangup']) assert.deepEqual(await handleInbound(env, { id: 'e' + t, event_type: t, payload: { call_control_id: 'sup1', client_state: stateOf(IN_ID, 's') } }, { tx: async () => { throw new Error('no command may be sent'); } }), { ignored: 'listener' });
  assert.equal(env.RATE.m.get('ccin:' + IN_ID), before);
  /* outgoing: the supervisor leg carries no client_state, so the provider hands the core no event at all */
  for (const t of ['call.initiated', 'call.answered', 'call.hangup']) assert.deepEqual(telnyx.parse(J({ data: { id: 'x', event_type: t, payload: { call_control_id: 'sup2', direction: 'outgoing' } } })), []);
});
test('/api/cc: the board actions are for a manager; listening needs a person with her own phone on file', async () => {
  const env = mkEnv({ ['caller:' + BOSS]: J({ name: 'מנהל בדיקה', email: 'boss@example.test', active: true }), ['ccin:' + IN_ID]: J(inCall(IN_ID, A1)) }, { TELNYX_CC_APP_ID: 'app1', CC_NUMBER: '+' + CC });
  const logs = [], cmds = [];
  const d = { okJson, deny, isAdmin, now: () => THU_NOON, rolesOf: async (_e, w) => (w === 'boss@example.test' ? ['admin'] : ['sales']), logEvent: async (_e, r) => { logs.push(r); },
    tx: async (_e, _p, body) => { cmds.push(body); return { ok: true, status: 200, data: { call_control_id: 'sup' } }; }, board: (e, a, b, x) => boardAction(e, a, b, x) };
  const post = async (who, body) => (await handleCc(new Request('https://x/api/cc', { method: 'POST', headers: who ? { 'x-ishur-user': who } : {}, body: J({ admin_key: 'k', ...body }) }), env, '', d)).json();
  const no = await post('dana@example.test', { action: 'board' }); assert.equal(no.ok, false); assert.equal(no.error, 'admin-only'); assert.ok(no.he);
  assert.equal((await post('dana@example.test', { action: 'set', name: 'whisper', on: true })).error, 'admin-only'); assert.equal(env.RATE.m.has('ccset:whisper'), false);
  assert.equal((await handleCc(new Request('https://x/api/cc', { method: 'POST', body: J({ admin_key: 'wrong', action: 'board' }) }), env, '', d)).status, 403);
  const b = await post('boss@example.test', { action: 'board' }); assert.equal(b.ok, true); assert.equal(b.me.can_join, true);
  assert.equal((await post('', { action: 'board' })).me.can_join, false, 'the bare key reads, and cannot join');
  assert.equal((await post('', { action: 'supervise', id: IN_ID, mode: 'monitor' })).error, 'no-phone'); assert.equal(cmds.length, 0);
  const s = await post('boss@example.test', { action: 'supervise', id: IN_ID, mode: 'monitor' }); assert.equal(s.ok, true); assert.equal(cmds[0].to, '+' + BOSS);
  assert.equal(logs.length, 2); assert.match(logs[1].action, /מנהל בדיקה ביקש\/ה להאזין/); assert.equal(logs[1].review, true);
  assert.equal((await post('boss@example.test', { action: 'supervise', id: IN_ID, mode: 'whisper' })).error, 'whisper-off');
  assert.equal((await post('boss@example.test', { action: 'set', name: 'inbound', on: true })).error, 'bad-name'); assert.equal(env.RATE.m.has('ccset:inbound'), false, 'the set action cannot turn the centre on');
  const on = await post('boss@example.test', { action: 'set', name: 'whisper', on: true }); assert.deepEqual([on.ok, on.changed, on.on], [true, true, true]); assert.equal(env.RATE.m.get('ccset:whisper'), 'on');
  assert.equal((await post('boss@example.test', { action: 'supervise', id: IN_ID, mode: 'whisper' })).ok, true); assert.equal(cmds[1].supervisor_role, 'whisper');
  /* the actions of before still answer */
  assert.equal((await post('boss@example.test', { action: 'live' })).ok, true);
});

/* ── routing ── */
test('routing: no key = the order of before; the manager\'s order and switch; the last agent who talked still comes first', () => {
  const av = [{ phone: A1, since: 30 }, { phone: A2, since: 10 }, { phone: A3, since: 20 }];
  for (const r of [undefined, null, {}, { order: [], off: [] }]) assert.deepEqual(orderAgents(av, null, r).map(a => a.phone), [A2, A3, A1]);
  assert.deepEqual(orderAgents(av, null, { order: [A3, A1], off: [] }).map(a => a.phone), [A3, A1, A2]);
  assert.deepEqual(orderAgents(av, A2, { order: [A3, A1, A2], off: [] }).map(a => a.phone), [A2, A3, A1]);
  assert.deepEqual(orderAgents(av, A2, { order: [A3, A1, A2], off: [A2] }).map(a => a.phone), [A3, A1], 'switched off is never rung, even for her own customer');
  assert.deepEqual(orderAgents(av, null, { order: [], off: [A1, A2, A3] }), []);
});
test('routing through the real call flow: an agent switched off is not rung; all off = the no-agent path, no phone rings', async () => {
  const mk = routing => { const env = mkEnv({ 'ccset:inbound': 'on', ['callshift:' + A1]: J({ in: THU_NOON - 60e3 }), ['callshift:' + A2]: J({ in: THU_NOON - 30e3 }), ...(routing ? { 'ccset:routing': J(routing) } : {}) },
      { AUDIT_R2: r2(), TELNYX_KEY: 'k', TELNYX_CC_APP_ID: 'app1', TELNYX_PUBLIC_KEY: 'pk', CC_NUMBER: '+' + CC, CC_AUDIO_BASE: 'https://x.test/a' });
    const cmds = []; let legs = 0;
    const d = { now: () => THU_NOON, shabbatHold: () => false, tx: async (_e, path, body) => { cmds.push({ path, body }); return { ok: true, status: 200, data: path === '/calls' ? { call_control_id: 'ag' + (++legs) } : {} }; } };
    const ev = (t, leg, extra = {}) => handleInbound(env, { id: 'e' + Math.random(), event_type: t, payload: { call_control_id: leg, ...extra } }, d);
    return { env, cmds, ev, id: () => JSON.parse([...env.RATE.m.entries()].find(([k]) => k.startsWith('ccin:'))[1]).id }; };
  const run = async w => { await w.ev('call.initiated', 'cleg', { direction: 'incoming', from: '+' + CALLER, to: '+' + CC }); await w.ev('call.answered', 'cleg', { client_state: stateOf(w.id(), 'c') }); await w.ev('call.playback.ended', 'cleg', { client_state: stateOf(w.id(), 'c', null, 'g') }); return w.cmds.filter(c => c.path === '/calls').map(c => c.body.to); };
  assert.deepEqual(await run(mk(null)), ['+' + A1], 'no key: longest available first, as before');
  assert.deepEqual(await run(mk({ order: [A2, A1], off: [] })), ['+' + A2]);
  assert.deepEqual(await run(mk({ order: [A1, A2], off: [A1] })), ['+' + A2]);
  const w = mk({ order: [], off: [A1, A2] }); assert.deepEqual(await run(w), []);
  assert.ok(w.cmds.some(c => /hello_no_agent\.mp3$/.test(c.body.audio_url || '')), 'the caller hears "no agent available"');
});
test('the routing action saves phones from agent ids, ignores unknown ids, and the board shows the list', async () => {
  const env = mkEnv({ ['callshift:' + A2]: J({ in: THU_NOON - 60e3 }) });
  const [a1, a2, a3] = await Promise.all([A1, A2, A3].map(aidOf));
  assert.match(a1, /^[0-9a-f]{12}$/); assert.notEqual(a1, a2);
  const r = await boardAction(env, 'routing', { order: [a3, 'zzzz', a1, a2, a3], off: [a1, A2] }, { now: THU_NOON, who: 'boss@example.test' });
  assert.equal(r.changed, true);
  const saved = JSON.parse(env.RATE.m.get('ccset:routing')); assert.deepEqual(saved.order, [A3, A1, A2]); assert.deepEqual(saved.off, [A1]); assert.equal(saved.by, 'boss@example.test');
  const b = await board(env, { now: THU_NOON });
  assert.deepEqual(b.routing, [{ aid: a3, name: 'נועה בדיקה', on: true, available: false }, { aid: a1, name: 'דנה בדיקה', on: false, available: false }, { aid: a2, name: 'מאיה בדיקה', on: true, available: true }]);
  assert.deepEqual(routingRows([{ phone: A2, aid: 'b', name: 'ב' }, { phone: A1, aid: 'a', name: 'א' }], null).map(x => x.aid), ['a', 'b']);
});

/* ── history ── */
test('counters: talk keeps its {s, n} shape; the longest call, the last call and a not-answered call go to ccstat', async () => {
  const env = mkEnv();
  await addTalk(env, A1, 100, THU_NOON); await addTalk(env, A1, 250, THU_NOON + 60e3); await addTalk(env, A1, 30, THU_NOON + 120e3); await addStat(env, A1, { miss: 1 }, THU_NOON + 180e3);
  const day = ilDay(THU_NOON);
  assert.deepEqual(JSON.parse(env.RATE.m.get(`cctalk:${A1}:${day}`)), { s: 380, n: 3 });
  assert.deepEqual(JSON.parse(env.RATE.m.get(`ccstat:${A1}:${day}`)), { miss: 1, max: 250, last: THU_NOON + 120e3 });
  assert.deepEqual(sumDays([{ s: 380, n: 3 }, null, { s: 20, n: 1 }], [{ miss: 1, max: 250, last: 5 }, undefined, { miss: 2, max: 20, last: 9 }]), { calls: 7, answered: 4, missed: 3, talk_s: 400, avg_s: 100, max_s: 250, last: 9 });
});
test('history: today / 7 days / 30 days per agent, across a month boundary, most talk first', async () => {
  const env = mkEnv(), now = Date.parse('2027-01-03T10:00:00Z');
  await addTalk(env, A1, 120, now); await addTalk(env, A1, 60, now - 2 * 86400e3); await addTalk(env, A1, 600, now - 5 * 86400e3 /* 29/12, the month before */); await addTalk(env, A1, 900, now - 20 * 86400e3); await addTalk(env, A1, 999, now - 40 * 86400e3);
  await addStat(env, A1, { miss: 1 }, now - 86400e3); await addTalk(env, A2, 500, now);
  assert.equal(daysOf('week', now).length, 7); assert.equal(daysOf('month', now).length, 30); assert.deepEqual(daysOf('today', now), ['2027-01-03']);
  const row = async r => (await history(env, r, now)).rows.find(x => x.name === 'דנה בדיקה');
  assert.deepEqual(await row('today'), { name: 'דנה בדיקה', calls: 1, answered: 1, missed: 0, talk_s: 120, avg_s: 120, max_s: 120 });
  assert.deepEqual(await row('week'), { name: 'דנה בדיקה', calls: 4, answered: 3, missed: 1, talk_s: 780, avg_s: 260, max_s: 600 });
  assert.deepEqual(await row('month'), { name: 'דנה בדיקה', calls: 5, answered: 4, missed: 1, talk_s: 1680, avg_s: 420, max_s: 900 });
  const h = await history(env, 'today', now); assert.deepEqual(h.rows.map(x => x.name), ['מאיה בדיקה', 'דנה בדיקה', 'נועה בדיקה']); assert.deepEqual(h.total, { calls: 2, answered: 2, missed: 0, talk_s: 620 });
  assert.equal((await history(env, 'nonsense', now)).range, 'today');
  assert.equal(JSON.stringify(h).includes(A1), false);
});

/* ── the transcript step ── */
test('transcription never runs while its switch is off; on = one recording, kept beside the recording, never twice', async () => {
  const env = mkEnv({ ['recmeta:' + REP_ID]: J({ bytes: 2048 }) }, { AUDIT_R2: r2() });
  await env.AUDIT_R2.put('rec/' + REP_ID, new Uint8Array(2048).fill(7).buffer);
  let runs = 0; const d = { transcribeAudio: async (_e, b64, id) => { runs++; assert.equal(id, REP_ID); assert.equal(Buffer.from(b64, 'base64').length, 2048); return ' שלום, מדברת דנה ' ; } };
  const ai = { run: async () => { runs++; return { text: 'x' }; } };
  for (const v of [null, 'off', '', 'true', '1']) { if (v == null) await env.RATE.delete('ccset:transcribe'); else await env.RATE.put('ccset:transcribe', v);
    const r = await transcribe({ ...env, AI: ai }, REP_ID, d, THU_NOON); assert.equal(r.error, 'switched-off', String(v)); }
  assert.equal(runs, 0); assert.equal(env.RATE.m.has('cctr:' + REP_ID), false);
  assert.deepEqual(await transcriptOf(env, REP_ID), { ok: true, id: REP_ID, text: '', at: 0, has_recording: true, can_make: false });
  await env.RATE.put('ccset:transcribe', 'on');
  assert.equal((await transcribe(env, 'call_abcdefghij', d, THU_NOON)).error, 'bad-id', 'only the human calls');
  assert.equal((await transcribe(env, IN_ID, d, THU_NOON)).error, 'no-recording');
  assert.equal((await transcribe(env, REP_ID, {}, THU_NOON)).error, 'no-model');
  const r = await transcribe(env, REP_ID, d, THU_NOON); assert.deepEqual([r.ok, r.changed, r.text], [true, true, 'שלום, מדברת דנה']); assert.equal(runs, 1);
  assert.equal(JSON.parse(env.RATE.m.get('cctr:' + REP_ID)).text, 'שלום, מדברת דנה'); assert.ok(env.AUDIT_R2.m.has('rec-tr/' + REP_ID + '.json'));
  const again = await transcribe(env, REP_ID, d, THU_NOON); assert.equal(again.existed, true); assert.equal(again.changed, undefined); assert.equal(runs, 1);
  assert.equal((await transcriptOf(env, REP_ID)).text, 'שלום, מדברת דנה');
  /* the Worker's own model: asked in Hebrew, its "text" is what is kept; a file over the cap is not sent */
  const env2 = { ...mkEnv({ 'ccset:transcribe': 'on' }, { AUDIT_R2: r2() }), AI: { run: async (model, input) => { assert.equal(model, '@cf/openai/whisper-large-v3-turbo'); assert.equal(input.language, 'he'); assert.equal(typeof input.audio, 'string'); return { text: 'בדיקה' }; } } };
  await env2.AUDIT_R2.put('rec/' + IN_ID, new Uint8Array(64).buffer); assert.equal((await transcribe(env2, IN_ID, {}, THU_NOON)).text, 'בדיקה');
  await env2.AUDIT_R2.put('rec/' + REP_ID, new ArrayBuffer(TRANSCRIBE_MAX_BYTES + 1)); assert.equal((await transcribe(env2, REP_ID, {}, THU_NOON)).error, 'too-long');
});
