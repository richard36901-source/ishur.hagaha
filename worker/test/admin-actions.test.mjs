// node --test worker/test/admin-actions.test.mjs — 05/12/2026 (Richard): the routine operations he presses himself.
// Fake KV, sheet and Meta; clock Tue 03/11/2026 10:00 IL. Roles come from the real crew.js accessOf.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import worker, { _drainCallRounds } from '../index.js';
import { handleAdminAction, crmMoneyGate, roundGuests, nextSendDay, WORDS, NEEDS, WHY_HE } from '../admin-actions.js';
import { todayStatus } from '../ops-plan.js';
import { quietRead } from '../team-log.js';
import { accessOf } from '../crew.js';
import { okJson, deny } from '../lib.js';

const NOW = Date.parse('2026-11-03T08:00:00Z');   /* Tue 10:00 IL */
const TODAY = '2026-11-03', THU = '2026-11-05', FRI = '2026-11-06', SAT = '2026-11-07', EVENT = '2026-11-12';
const TOK = 'abcd1234-1111-4111-8111-111111111111', OTHER = 'ffff1234-1111-4111-8111-111111111111';
const OWNER = 'richardtomskiy@gmail.com', MANAGER = 'shalevdrix3@gmail.com', REP = 'dana@x.co', STRANGER = 'someone@x.co';
const J = JSON.stringify;

function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m,
    get: async (k, type) => { if (!m.has(k)) return null; const v = m.get(k); return type === 'json' ? JSON.parse(v) : v; },
    put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '', limit = 1000 } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).slice(0, limit).map(name => ({ name })), list_complete: true }),
    getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: null }) };
}
function eventRow({ token = TOK, date = EVENT, plan = 'הכל כלול', paid = 'כן', cancelled = '' } = {}) {
  const ev = new Array(50).fill('');
  ev[1] = token; ev[2] = 'הדר ויצחק'; ev[3] = '0509999999'; ev[5] = 'חתונה'; ev[6] = date; ev[7] = paid; ev[27] = cancelled;
  ev[31] = plan; ev[34] = 'הדר ויצחק'; ev[36] = '19:30'; ev[37] = 'יקנעם'; ev[38] = 'אולמי סקיי'; ev[43] = 'כן';
  return ev;
}
function guestRow({ token = TOK, id, phone, rsvp = '', last = '' }) {
  const g = new Array(31).fill(''); g[2] = id; g[3] = 'אורח ' + id; g[4] = phone; g[15] = rsvp; g[22] = last; g[28] = token; return g;
}
const GUESTS = [
  guestRow({ id: 'g1', phone: '972501111111' }),                                  /* never answered */
  guestRow({ id: 'g2', phone: '972502222222' }),                                  /* never answered */
  guestRow({ id: 'g3', phone: '972503333333', rsvp: 'מתלבט' }),                   /* undecided */
  guestRow({ id: 'g4', phone: '972504444444', rsvp: 'מגיע' }),                    /* final */
  guestRow({ id: 'g5', phone: '972505555555', rsvp: 'לא מגיע' }),                 /* final */
  guestRow({ id: 'g6', phone: '14155550100' }),                                   /* abroad: never dialled */
  guestRow({ id: 'g7', phone: '972507777777', last: 'ביקש לא להתקשר' }),          /* asked not to be called */
  guestRow({ id: 'x1', phone: '972508888888', token: OTHER }),                    /* another event */
];
const snap = (over = {}) => ({ events: { values: [eventRow(over), eventRow({ token: OTHER })] }, guests: { values: GUESTS } });
const STAFF = { ['caller:972501111111']: J({ name: 'דנה', email: REP, active: true }) };

/* ── handler level: the real role resolution, spies instead of the sheet ── */
function rig({ store = {}, raw = snap(), undelivered = {}, blastsOff = false, now = NOW } = {}) {
  const RATE = kv({ ...STAFF, ...store }), log = [];
  const env = { RATE, ADMIN_KEY: 'k' };
  const d = { access: accessOf, okJson, deny, logEvent: async (e, row) => { log.push(row); }, snapshot: async () => raw, undelivered: async () => undelivered, blastsOff: async () => blastsOff, now: () => now };
  const call = async (who, body) => { const r = await handleAdminAction(new Request('https://x/api/admin/action', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(who ? { 'x-ishur-user': who } : {}) }, body: J({ admin_key: 'k', token: TOK, ...body }) }), env, '', d); return { status: r.status, j: await r.json().catch(() => ({})) }; };
  return { RATE, log, call, env, d };
}
const twoStep = async (r, who, body) => { const pre = await r.call(who, body); if (!pre.j.confirm_required) return { pre, res: null }; return { pre, res: await r.call(who, { ...body, confirm: pre.j.confirm_required }) }; };

test('roles: calling and sending = owner or manager; money = owner only; a rep and a stranger get nothing; no key, no entry', async () => {
  const lead = ['status', 'call-round', 'call-round-cancel', 'retry-failed'], money = ['invoice-number', 'pay-wait'];
  assert.deepEqual(Object.keys(NEEDS).sort(), [...lead, ...money].sort(), 'every action has a role');
  const body = a => ({ action: a, at: THU, number: '1001' });
  for (const a of [...lead, ...money]) {
    const r = rig();
    assert.equal((await r.call(REP, body(a))).status, 403, `rep · ${a}`);
    assert.equal((await r.call(STRANGER, body(a))).status, 403, `stranger · ${a}`);
    assert.notEqual((await r.call(OWNER, body(a))).status, 403, `owner · ${a}`);
    assert.notEqual((await r.call('', body(a))).status, 403, `bare key = owner · ${a}`);
    assert.equal((await r.call(MANAGER, body(a))).status, money.includes(a) ? 403 : 200, `manager · ${a}`);
    const bad = await handleAdminAction(new Request('https://x/api/admin/action', { method: 'POST', body: J({ admin_key: 'wrong', token: TOK, ...body(a) }) }), r.env, '', r.d);
    assert.equal(bad.status, 403, `wrong key · ${a}`);
    assert.equal(r.log.length, 0); assert.equal(r.RATE.m.size, Object.keys(STAFF).length, `nothing written without a confirm · ${a}`);
  }
  const r = rig(); assert.equal((await r.call(OWNER, { action: 'send-now' })).status, 400, 'an unknown action is refused');
});

test('call round: first request only describes; the second writes callround:<token> with who never answered, and a journal line with the person', async () => {
  const r = rig();
  const pre = await r.call(MANAGER, { action: 'call-round', at: THU, scope: 'noanswer' });
  assert.equal(pre.j.applied, false); assert.equal(pre.j.confirm_required, WORDS['call-round']); assert.match(pre.j.body, /2 אורחים/); assert.match(pre.j.body, /שום דבר לא יוצא עכשיו/);
  assert.equal(r.RATE.m.has('callround:' + TOK), false, 'nothing is written before the confirm');
  assert.equal((await r.call(MANAGER, { action: 'call-round', at: THU, confirm: 'כן' })).j.applied, false, 'a wrong confirm word writes nothing');
  assert.equal(r.RATE.m.has('callround:' + TOK), false);
  const res = await r.call(MANAGER, { action: 'call-round', at: THU, scope: 'noanswer', confirm: pre.j.confirm_required });
  assert.equal(res.j.applied, true);
  const job = JSON.parse(r.RATE.m.get('callround:' + TOK));
  assert.deepEqual(job.guest_ids, ['g1', 'g2']); assert.equal(job.at, THU); assert.equal(job.done, undefined);
  assert.deepEqual(Object.keys(job).sort(), ['at', 'by', 'guest_ids', 'note', 'set_at'], 'the shape /api/call-round writes, plus who');
  assert.equal(r.log.length, 1); assert.equal(r.log[0].area, 'שיחות'); assert.match(r.log[0].detail, /shalevdrix3@gmail\.com/); assert.equal(r.log[0].token, TOK);
  /* a second round while one waits is refused; cancelling it is two steps too */
  assert.equal((await r.call(OWNER, { action: 'call-round', at: THU })).j.error, 'round-pending');
  const x = await twoStep(r, OWNER, { action: 'call-round-cancel' });
  assert.equal(x.pre.j.applied, false); assert.equal(x.res.j.applied, true); assert.equal(r.RATE.m.has('callround:' + TOK), false);
  assert.match(r.log[1].detail, /richardtomskiy@gmail\.com/);
});

test('call round: "everyone without a final answer" adds the undecided, never a final answer, a number abroad or "do not call"', () => {
  assert.deepEqual(roundGuests(snap(), TOK, 'open'), ['g1', 'g2', 'g3']);
  assert.deepEqual(roundGuests(snap(), TOK, 'noanswer'), ['g1', 'g2']);
});

test('call round: refused on Friday, Shabbat, a past date, a day after the event, a past / cancelled / stopped event and a plan without calls', async () => {
  const no = async (over, body, code) => { const r = rig(over); const a = await r.call(OWNER, { action: 'call-round', at: THU, ...body, confirm: WORDS['call-round'] }); assert.equal(a.j.error, code, code); assert.ok(WHY_HE[code], 'a plain Hebrew line for ' + code); assert.equal(a.j.he.startsWith(WHY_HE[code]), true); assert.equal(r.RATE.m.has('callround:' + TOK), false, code + ': nothing written'); assert.equal(r.log.length, 0); };
  await no({}, { at: FRI }, 'not-call-day');
  await no({}, { at: SAT }, 'not-call-day');
  await no({}, { at: '2026-11-02' }, 'date-in-past');
  await no({}, { at: '2026-02-31' }, 'bad-date');
  await no({}, { at: '2026-11-15' }, 'after-event');
  await no({ raw: snap({ date: '2026-11-01' }) }, {}, 'event-passed');
  await no({ raw: snap({ cancelled: 'כן' }) }, {}, 'event-cancelled');
  await no({ store: { ['hold:' + TOK]: '1' } }, {}, 'event-stopped');
  await no({ store: { ['clientstop:' + TOK]: '{}' } }, {}, 'event-stopped');
  await no({ store: { ['nocalls:' + TOK]: '1' } }, {}, 'event-stopped');
  await no({ store: { ['callstop:' + TOK]: '1' } }, {}, 'event-stopped');
  await no({ raw: snap({ plan: 'בסיס' }) }, {}, 'no-calls-in-plan');
  await no({ raw: null }, {}, 'no-list');
});

test('resend to the refused: reopens only the refused guests of this event; strikes and dead numbers stay; nothing is sent', async () => {
  const P1 = '972501111111', P2 = '972502222222', P3 = '972503333333';
  const store = { [`wferr:${TOK}:1:${P1}`]: '131049', [`wferr:${TOK}:2:${P2}`]: '130472', [`wfail:${TOK}:2:${P2}`]: '2', [`wdead:${TOK}:1:${P3}`]: '131026',
    [`wave:${TOK}:1`]: '1', [`wave:${TOK}:2`]: '1', [`wave:${OTHER}:1`]: '1', [`wferr:${OTHER}:1:${P1}`]: '131049', [`gday:${P1}:${TODAY}`]: '1' };
  const undelivered = { [TOK]: { list: [{ phone: P1, wave: '1', kind: 'held' }, { phone: P2, wave: '2', kind: 'retry' }, { phone: P3, wave: '1', kind: 'dead' }] }, [OTHER]: { list: [{ phone: P1, wave: '1', kind: 'held' }] } };
  const r = rig({ store, undelivered });
  const pre = await r.call(MANAGER, { action: 'retry-failed' });
  assert.equal(pre.j.confirm_required, WORDS['retry-failed']); assert.match(pre.j.body, /2 אורחים/); assert.match(pre.j.body, /לא בלילה ולא בשבת/);
  for (const k of Object.keys(store)) assert.equal(r.RATE.m.has(k), true, 'untouched before the confirm: ' + k);
  const res = await r.call(MANAGER, { action: 'retry-failed', confirm: pre.j.confirm_required });
  assert.deepEqual({ applied: res.j.applied, reopened: res.j.reopened, waves: res.j.waves, dead: res.j.dead }, { applied: true, reopened: 2, waves: ['1', '2'], dead: 1 });
  for (const k of [`wferr:${TOK}:1:${P1}`, `wferr:${TOK}:2:${P2}`, `wave:${TOK}:1`, `wave:${TOK}:2`, `gday:${P1}:${TODAY}`]) assert.equal(r.RATE.m.has(k), false, 'reopened: ' + k);
  for (const k of [`wfail:${TOK}:2:${P2}`, `wdead:${TOK}:1:${P3}`, `wave:${OTHER}:1`, `wferr:${OTHER}:1:${P1}`]) assert.equal(r.RATE.m.has(k), true, 'kept: ' + k);
  assert.equal(r.RATE.m.get('pacer:pending'), TODAY, 'the pacer is woken; it sends in its own window');
  assert.equal(r.log.length, 1); assert.equal(r.log[0].area, 'שליחה'); assert.match(r.log[0].detail, /shalevdrix3@gmail\.com/);
});

test('resend to the refused: refused when nobody is left, on a past event, from the day before the event, on a stopped event and while manual sends are off', async () => {
  const one = { [TOK]: { list: [{ phone: '972501111111', wave: '1', kind: 'held' }] } };
  const no = async (over, code) => { const r = rig({ undelivered: one, ...over }); const before = r.RATE.m.size; const a = await r.call(OWNER, { action: 'retry-failed', confirm: WORDS['retry-failed'] }); assert.equal(a.j.error, code, code); assert.equal(r.RATE.m.size, before); assert.equal(r.log.length, 0); };
  await no({ undelivered: {} }, 'nobody');
  await no({ undelivered: { [TOK]: { list: [{ phone: '972503333333', wave: '1', kind: 'dead' }] } } }, 'nobody');
  await no({ raw: snap({ date: '2026-11-01' }) }, 'event-passed');
  await no({ raw: snap({ date: '2026-11-04' }) }, 'too-close');
  await no({ store: { ['hold:' + TOK]: '1' } }, 'event-stopped');
  await no({ blastsOff: true }, 'blasts-off');
});

test('resend to the refused, pressed at night: the day-before rule is asked about the day the message will really leave', async () => {
  const NIGHT = Date.parse('2026-11-03T19:00:00Z');   /* Tue 21:00 IL: the window is closed, the pacer sends on Wed 04/11 */
  assert.equal(nextSendDay(NOW), TODAY); assert.equal(nextSendDay(NIGHT), '2026-11-04');
  assert.equal(nextSendDay(Date.parse('2026-11-06T13:00:00Z')), '2026-11-08', 'Friday afternoon → Sunday, never Shabbat');
  const one = { [TOK]: { list: [{ phone: '972501111111', wave: '1', kind: 'held' }] } };
  const thu = rig({ undelivered: one, now: NIGHT, raw: snap({ date: '2026-11-05' }) });
  assert.equal((await thu.call(OWNER, { action: 'retry-failed', confirm: WORDS['retry-failed'] })).j.error, 'too-close', 'Wed is the day before a Thursday event');
  assert.equal(thu.log.length, 0);
  const day = rig({ undelivered: one, raw: snap({ date: '2026-11-05' }) });
  assert.equal((await day.call(OWNER, { action: 'retry-failed' })).j.confirm_required, WORDS['retry-failed'], 'the same event in the morning, two days ahead, is fine');
  const fri = rig({ undelivered: one, now: NIGHT, raw: snap({ date: '2026-11-06' }) });
  const pre = await fri.call(OWNER, { action: 'retry-failed' }); assert.match(pre.j.body, /ב-04\/11/);
  assert.equal((await fri.call(OWNER, { action: 'retry-failed', confirm: pre.j.confirm_required })).j.send_day, '2026-11-04');
});

test('invoice number: kept beside the issued invoice (invoice:<token>:m<number>); invoice:<token> is never created or changed; bad numbers refused', async () => {
  const r = rig();
  assert.equal((await r.call(OWNER, { action: 'invoice-number', number: 'a b<c' })).j.error, 'bad-number');
  const a = await twoStep(r, OWNER, { action: 'invoice-number', number: '20431' });
  assert.equal(a.pre.j.applied, false); assert.equal(a.res.j.applied, true);
  assert.equal(r.RATE.m.has('invoice:' + TOK), false, 'a typed number never stands in for an issued invoice');
  const rec = JSON.parse(r.RATE.m.get(`invoice:${TOK}:m20431`)); assert.equal(rec.number, '20431'); assert.equal(rec.manual, true); assert.equal(rec.url, undefined); assert.match(rec.by, /richardtomskiy/);
  assert.equal(r.log[0].area, 'תשלום'); assert.match(r.log[0].detail, /richardtomskiy@gmail\.com/);
  assert.equal((await r.call(OWNER, { action: 'invoice-number', number: '20431' })).j.unchanged, true); assert.equal(r.log.length, 1);
  const real = J({ url: 'https://inv.example/1', number: '555', id: 'x', at: '2026-11-01T00:00:00Z' });
  const r2 = rig({ store: { ['invoice:' + TOK]: real } });
  assert.equal((await r2.call(OWNER, { action: 'invoice-number', number: '555' })).j.unchanged, true, 'the issued number is already there');
  const b = await twoStep(r2, OWNER, { action: 'invoice-number', number: '556' });
  assert.match(b.pre.j.body, /555/); assert.equal(b.res.j.applied, true); assert.equal(r2.RATE.m.get('invoice:' + TOK), real, 'the issued invoice is untouched');
  const st = await r2.call(OWNER, { action: 'status' }); assert.equal(st.j.invoice_number, '555'); assert.deepEqual(st.j.manual_numbers, ['556']);
  const ms = (await r2.call(MANAGER, { action: 'status' })).j; assert.equal(ms.invoice_number, undefined); assert.equal(ms.manual_numbers, undefined, 'the manager is not shown money');
});

test('waiting for payment: a label the owner sets and removes; refused on an event already marked paid', async () => {
  const r = rig({ raw: snap({ paid: '' }) });
  const a = await twoStep(r, OWNER, { action: 'pay-wait', on: true });
  assert.equal(a.pre.j.applied, false); assert.equal(a.res.j.pay_wait, true); assert.match(JSON.parse(r.RATE.m.get('paywait:' + TOK)).by, /richardtomskiy/);
  assert.equal((await r.call(OWNER, { action: 'status' })).j.pay_wait, true);
  const b = await twoStep(r, OWNER, { action: 'pay-wait', on: false }); assert.equal(b.res.j.pay_wait, false); assert.equal(r.RATE.m.has('paywait:' + TOK), false);
  assert.equal(r.log.length, 2);
  const paid = rig(); assert.equal((await paid.call(OWNER, { action: 'pay-wait', on: true, confirm: WORDS['pay-wait'] })).j.error, 'already-paid'); assert.equal(paid.RATE.m.has('paywait:' + TOK), false);
  /* marked paid afterwards ("סימון שולם"): the label is no longer shown, without anyone removing it */
  const later = rig({ store: { ['paywait:' + TOK]: J({ at: 'x', by: 'y' }) } }); assert.equal((await later.call(OWNER, { action: 'status' })).j.pay_wait, false);
});

test('"סימון שולם" (crm mark_paid) is the owner\'s: the gate stops everyone else and lets every other crm request through', async () => {
  const env = { RATE: kv(STAFF), ADMIN_KEY: 'k' }, d = { access: accessOf, deny };
  const rq = (who, body, path = `/api/crm/clients/${TOK}/action`, method = 'POST') => new Request('https://x' + path, { method, headers: { 'Content-Type': 'application/json', 'x-admin-key': 'k', ...(who ? { 'x-ishur-user': who } : {}) }, ...(method === 'POST' ? { body: J(body) } : {}) });
  const gate = async (who, body, path, method) => { const q = rq(who, body, path, method); const out = await crmMoneyGate(q, env, '', new URL(q.url).pathname, d); if (method !== 'GET') assert.deepEqual(await q.json(), body, 'the request body is still readable by handleCrm'); return out; };
  for (const who of [MANAGER, REP, STRANGER]) assert.equal((await gate(who, { action: 'mark_paid' })).status, 403, who);
  assert.equal(await gate(OWNER, { action: 'mark_paid' }), null);
  assert.equal(await gate('', { action: 'mark_paid', admin_key: 'k' }), null, 'the worker\'s own in-process call (bare key) passes');
  assert.equal(await gate(MANAGER, { action: 'hold' }), null, 'other actions are not touched');
  assert.equal(await gate(MANAGER, { action: 'mark_paid' }, '/api/crm/leads'), null);
  assert.equal(await gate(MANAGER, null, `/api/crm/clients/${TOK}`, 'GET'), null);
});

/* ── through the real Worker: the stored round is the one the real drain opens, and nothing leaves ── */
let outbound, snapshot, realFetch;
beforeEach((t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  realFetch = globalThis.fetch; outbound = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url), json = o => new Response(J(o), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (u === 'https://hook.test/status') return json(snapshot);
    if (/graph\.facebook\.com\/.*\/messages$|retellai\.com/.test(u)) outbound.push(u);
    return json({});
  };
});
afterEach((t) => { globalThis.fetch = realFetch; t.mock.timers.reset(); });
const wenv = (store = {}) => ({ RATE: kv(store), HOOK_STATUS: 'https://hook.test/status', HOOK_EVENTS: 'https://hook.test/events', WA_PHONE_ID_GUESTS: 'A', WA_TOKEN_GUESTS: 't', WA_TOKEN: 'tc', WA_PHONE_ID: 'C', ADMIN_KEY: 'k', RETELL_KEY: 'r', SHIR_FROM: '+97200' });
const wpost = async (e, body) => { const r = await worker.fetch(new Request('https://go.ishur.io/api/admin/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: J({ admin_key: 'k', token: TOK, ...body }) }), e, { waitUntil: () => {} }); return { status: r.status, j: await r.json().catch(() => ({})) }; };

test('real Worker: the route is wired; the round it stores is opened by the real drainCallRounds for exactly those guests; no message, no call', async () => {
  snapshot = snap(); const e = wenv();
  assert.equal((await worker.fetch(new Request('https://go.ishur.io/api/admin/action', { method: 'POST', body: J({ admin_key: 'nope', token: TOK, action: 'status' }) }), e, { waitUntil: () => {} })).status, 403);
  const pre = await wpost(e, { action: 'call-round', at: THU, scope: 'open' });
  assert.equal(pre.status, 200); assert.equal(pre.j.confirm_required, WORDS['call-round']); assert.equal(e.RATE.m.has('callround:' + TOK), false);
  const res = await wpost(e, { action: 'call-round', at: THU, scope: 'open', confirm: pre.j.confirm_required });
  assert.equal(res.j.applied, true); assert.deepEqual(res.j.round, { at: THU, n: 3, scope: 'open' });
  const dry = await _drainCallRounds(e, { dry: true, only: TOK });
  assert.deepEqual(dry.jobs, [{ token: TOK.slice(0, 8), due: false, would_flag: 3, at: THU }], 'not due before its day; 3 guests on the day');
  const live = await _drainCallRounds(e, { only: TOK });
  assert.deepEqual(live.jobs, [{ token: TOK.slice(0, 8), waiting: true, due: false }], 'today the real drain leaves it alone');
  assert.equal(JSON.parse(e.RATE.m.get('callround:' + TOK)).done, undefined);
  assert.deepEqual(outbound, [], 'no WhatsApp and no call left the Worker');
});

test('real Worker: resend to the refused reads the real undelivered list, reopens it, and sends nothing itself', async () => {
  snapshot = snap(); const P1 = '972501111111', P3 = '972503333333';
  const e = wenv({ [`wferr:${TOK}:1:${P1}`]: '131049', [`wdead:${TOK}:1:${P3}`]: '131026', [`wave:${TOK}:1`]: '1' });
  const pre = await wpost(e, { action: 'retry-failed' });
  assert.equal(pre.j.confirm_required, WORDS['retry-failed'], J(pre.j)); assert.match(pre.j.body, /^1 אורחים/);
  const res = await wpost(e, { action: 'retry-failed', confirm: pre.j.confirm_required });
  assert.deepEqual({ reopened: res.j.reopened, dead: res.j.dead }, { reopened: 1, dead: 1 });
  assert.equal(e.RATE.m.has(`wferr:${TOK}:1:${P1}`), false); assert.equal(e.RATE.m.has(`wave:${TOK}:1`), false); assert.equal(e.RATE.m.has(`wdead:${TOK}:1:${P3}`), true);
  assert.deepEqual(outbound, [], 'the button itself sends nothing');
});

/* ── "מה חסר היום": the page only orders what the server already computed ── */
test('missing today: red first (needs-you problems, then P0/P1 failures), and a brain finding the plan already says is dropped', () => {
  const ctx = { window: {} }; vm.runInNewContext(readFileSync(new URL('../../assets/missing.js', import.meta.url), 'utf8'), ctx);
  const merge = (p, b) => JSON.parse(JSON.stringify(ctx.window.IshurMissing.merge(p, b)));   /* arrays made in the vm realm have another Array prototype */
  /* the plan side is what the real todayStatus() answers for: Telnyx empty, Make not reading, 3 guest sends refused today */
  const status = todayStatus([], { now: NOW, today: TODAY, telnyx: { low: true, empty: true, available: 0 },
    rt: { make: { reader: { ok: false }, writer: { ok: true } }, wa: { totals: { rejected_today: 3 }, numbers: [{ role: 'guests', rejected_today: 3, failed_by_code: { 131049: 3 } }] } } });
  assert.deepEqual(status.problems.map(p => p.code), ['make', 'telnyx_balance', 'guest_failed']);
  const plan = { status };
  const brain = { findings: { open: [
    { id: 'make_down', status: 'fail', severity: 'P1', title_he: 'Make מושהה' },
    { id: 'balances_low:telnyx', status: 'warn', severity: 'P2', title_he: 'יתרה נמוכה: telnyx' },
    { id: 'template_watch:pending:ishur_rishon_a:he', status: 'warn', severity: 'P2', title_he: 'תבנית ממתינה מעל 24 שעות', detail: 'ishur_rishon_a' },
    { id: 'template_watch:rejected:ishur_rishon_b:he', status: 'fail', severity: 'P2', title_he: 'תבנית ishur_rishon_b נדחתה במטא' },
    { id: 'day_plan_gap:2026-11-03', status: 'fail', severity: 'P1', title_he: 'סוף יום: 2 שליחות לא יצאו' },
    { id: 'calls_addon_not_served:abcd1234', status: 'fail', severity: 'P0', title_he: 'סבב שיחות ששולם לא יצא' },
    { id: 'old', status: 'ok', severity: 'P1', title_he: 'נסגר' }] } };
  const out = merge(plan, brain);
  assert.deepEqual(out.map(x => [x.red, x.src, x.title.slice(0, 22)]), [
    [true, 'plan', 'Make לא עונה — הגיליון'], [true, 'plan', 'Telnyx: היתרה נגמרה ($'],
    [true, 'brain', 'סבב שיחות ששולם לא יצא'], [true, 'brain', 'סוף יום: 2 שליחות לא י'], [true, 'brain', 'תבנית ishur_rishon_b נ'],
    [false, 'plan', '3 הודעות לאורחים נכשלו'], [false, 'brain', 'תבנית ממתינה מעל 24 שע']]);
  assert.equal(out[1].href, 'https://portal.telnyx.com/'); assert.equal(out[3].href, 'brain.html');
  assert.equal(out.some(x => /Make מושהה|יתרה נמוכה/.test(x.title)), false, 'make_down and balances_low:telnyx are already said by the plan');
  assert.deepEqual(merge(null, null), []); assert.equal(merge(null, brain).length, 6, 'without the plan every open brain finding shows');
});

test('the back-office pages: Hebrew RTL, corners of 8px at most, and the buttons exist once each', () => {
  const page = readFileSync(new URL('../../next/today.html', import.meta.url), 'utf8');
  assert.match(page, /<html lang="he" dir="rtl">/); assert.match(page, /html\[data-theme=dark\]/);
  for (const m of page.matchAll(/border-radius:\s*(\d+)px/g)) assert.ok(Number(m[1]) <= 8, 'radius ' + m[1]);
  assert.match(page, /noindex/);
  const cl = readFileSync(new URL('../../next/clients.html', import.meta.url), 'utf8');
  for (const a of ['call-round', 'call-round-cancel', 'retry-failed', 'invoice-number', 'pay-wait']) assert.equal(cl.split(`data-aa="${a}"`).length - 1, a === 'pay-wait' ? 2 : 1, a);
  assert.match(cl, /b\.disabled = true;\n\s+try \{ if \(await twoStep\('\/api\/admin\/action'/, 'the button is disabled while the request is in flight');
  assert.match(readFileSync(new URL('../../next/assets/adminbar.js', import.meta.url), 'utf8'), /today\.html/);
});

test('opening the popup (action status) is a read for the action log; every other action is not', () => {
  assert.equal(quietRead('/api/admin/action', { action: 'status' }), true);
  for (const a of ['call-round', 'call-round-cancel', 'retry-failed', 'invoice-number', 'pay-wait', '']) assert.equal(quietRead('/api/admin/action', { action: a }), false, a);
});

/* the same gates through the Worker's own sign-in: a Google session keeps its identity all the way in (the sign-in gate
   drops an x-ishur-user a client sends, so only a real session proves the role), and the batch route cannot carry the route */
test('real Worker, signed in: a rep and a stranger are refused; the manager schedules but touches no money; "סימון שולם" stops at the gate for her', async () => {
  const { createSession } = await import('../auth.js');
  snapshot = snap();
  const U = (email, name, role, pages) => ['user:' + email, J({ email, name, role, pages, layers: [], active: true })];
  const e = wenv(Object.fromEntries([U(OWNER, 'ריצארד', 'owner', 'all'), U(MANAGER, 'שלו', 'staff', 'all'), U(REP, 'דנה', 'staff', ['sales']), U('noa@x.co', 'נועה', 'staff', ['journal']), ...Object.entries(STAFF)]));
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
  const post = async (path, body) => { const r = await worker.fetch(new Request('https://go.ishur.io' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://ishur.io' }, body: J(body) }), e, ctx); let j = {}; try { j = await r.json(); } catch {} return { status: r.status, j }; };
  const rep = await createSession(e, REP), stranger = await createSession(e, 'noa@x.co'), mgr = await createSession(e, MANAGER), own = await createSession(e, OWNER);
  for (const s of [rep, stranger]) for (const action of Object.keys(NEEDS)) { const r = await post('/api/admin/action', { session: s, token: TOK, action, at: THU, number: '7' }); assert.equal(r.status, 403, action); }
  const m1 = await post('/api/admin/action', { session: mgr, token: TOK, action: 'call-round', at: THU });
  assert.equal(m1.status, 200, J(m1.j)); assert.equal(m1.j.confirm_required, WORDS['call-round']);
  for (const action of ['invoice-number', 'pay-wait']) { const r = await post('/api/admin/action', { session: mgr, token: TOK, action, number: '7', confirm: WORDS[action] }); assert.equal(r.status, 403, action); assert.equal(r.j.error, 'not-allowed'); }
  assert.deepEqual((await post('/api/admin/action', { session: mgr, token: TOK, action: 'status' })).j.role, { owner: false, lead: true });
  assert.deepEqual((await post('/api/admin/action', { session: own, token: TOK, action: 'status' })).j.role, { owner: true, lead: true });
  const o1 = await post('/api/admin/action', { session: own, token: TOK, action: 'invoice-number', number: '7' }); assert.equal(o1.j.confirm_required, WORDS['invoice-number']);
  for (const s of [mgr, rep]) { const r = await post(`/api/crm/clients/${TOK}/action`, { session: s, action: 'mark_paid' }); assert.equal(r.status, 403); assert.equal(r.j.error, 'not-allowed'); }
  const o2 = await post(`/api/crm/clients/${TOK}/action`, { session: own, action: 'mark_paid' }); assert.notEqual(o2.j.error, 'not-allowed', 'the owner gets past the gate: ' + J(o2.j));
  const batch = await post('/api/admin/home', { session: rep, calls: [{ p: '/api/admin/action', m: 'POST', b: { token: TOK, action: 'status' } }] });
  assert.equal(batch.status, 200); for (const r of batch.j.results) assert.equal(r.s, 400, 'not a batchable read');
  assert.equal([...e.RATE.m.keys()].some(k => /^(callround|paywait|invoice):/.test(k)), false, 'nothing was written');
  assert.deepEqual(outbound, []);
});
