// node --test worker/test/defects-2026-12-20.test.mjs
// 20/12/2026, three defects:
//   1. a guest number stayed on hold all day after the 131042 balance was paid (Meta says LIMITED, not AVAILABLE)
//   2. /api/cap-status said TIER_250 by a silent default; Meta moved the limit to another field
//   3. the day plan listed a call round for today although its add-on starts on 27/12
// Offline: a fake KV and a fake Meta Graph API. Nothing leaves.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { holdReleasable, releaseDecision, MAX_BLIND_RELEASES, metaLimit, graphPhone, LIMIT_FIELD } from '../wa-health.js';
import worker, { _liftGuestHolds, _brainWaProbe, _waCapInfo } from '../index.js';
import { roundCards } from '../ops-calls.js';
import { composePlan } from '../ops-plan.js';
import { addonDialOk } from '../send-plan.js';
import { guestCapacity } from '../whatsapp.js';

function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: async (k, type) => { if (!m.has(k)) return null; const v = m.get(k); return type === 'json' ? JSON.parse(v) : v; },
    put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '', limit = 1000 } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).slice(0, limit).map(name => ({ name })), list_complete: true }),
    getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: null }) };
}
/* what Meta's health_status looks like for the two guest numbers */
const ent = (type, can, codes = [], text = '') => ({ entity_type: type, id: '1', can_send_message: can, ...(codes.length ? { errors: codes.map(c => ({ error_code: Number(c), error_description: text || 'x', possible_solution: 'y' })) } : {}) });
const NORMAL = { can_send_message: 'LIMITED', entities: [ent('PHONE_NUMBER', 'LIMITED', ['141010', '138024']), ent('WABA', 'AVAILABLE'), ent('BUSINESS', 'AVAILABLE'), ent('APP', 'LIMITED', ['138025'])] };
const UNPAID = { can_send_message: 'LIMITED', entities: [ent('PHONE_NUMBER', 'LIMITED', ['141010']), ent('WABA', 'LIMITED', ['131042'])] };
const BLOCKED = { can_send_message: 'BLOCKED', entities: [ent('WABA', 'BLOCKED', ['141010'])] };
const CAPTEXT = { can_send_message: 'LIMITED', entities: [ent('BUSINESS', 'LIMITED', ['141010'], 'You have reached the limit of business-initiated conversations')] };
const UNKNOWN = { can_send_message: 'LIMITED', entities: [ent('WABA', 'LIMITED', ['199999'])] };
const AVAILABLE = { can_send_message: 'AVAILABLE', entities: [ent('PHONE_NUMBER', 'AVAILABLE')] };

let realFetch, graph, asked;
beforeEach(() => {
  realFetch = globalThis.fetch; graph = {}; asked = [];
  globalThis.fetch = async (url) => {
    const u = String(url); asked.push(u);
    const m = u.match(/graph\.facebook\.com\/v[\d.]+\/([^?]+)\?fields=(.*)$/);
    if (m && graph[m[1]]) { const r = graph[m[1]](m[2]); return r instanceof Response ? r : new Response(JSON.stringify(r), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
    return new Response('{}', { status: 200 });
  };
});
afterEach(() => { globalThis.fetch = realFetch; });
const envOf = (store = {}, x = {}) => ({ WA_PHONE_ID_GUESTS: 'A', WA_PHONE_IDS_GUESTS: 'B', WA_TOKEN_GUESTS: 't', ADMIN_KEY: 'k', RATE: kv(store), ...x });
const HELD = () => new Date(Date.now() - 3 * 3600e3).toISOString();

/* ── 1. the hold ───────────────────────────────────────────────────────── */
test('holdReleasable: the reason decides, not the word', () => {
  assert.equal(holdReleasable(AVAILABLE).ok, true);
  const n = holdReleasable(NORMAL); assert.equal(n.ok, true); assert.equal(n.why, 'limited-benign'); assert.deepEqual(n.codes.sort(), ['138024', '138025', '141010']);
  const u = holdReleasable(UNPAID); assert.equal(u.ok, false); assert.equal(u.why, 'blocking-code'); assert.deepEqual(u.blocking, ['131042']);
  assert.equal(holdReleasable(BLOCKED).ok, false, 'BLOCKED keeps the hold even with benign codes only');
  assert.equal(holdReleasable(CAPTEXT).ok, false, 'the business-initiated cap text keeps it');
  assert.equal(holdReleasable(UNKNOWN).ok, false, 'an unknown code keeps it (a refused release costs guests a cap strike)');
  for (const bad of [null, undefined, {}, { entities: [] }, 'LIMITED']) assert.equal(holdReleasable(bad).ok, false, 'unreadable → fail closed');
  assert.equal(holdReleasable({ can_send_message: 'LIMITED' }).ok, true, 'LIMITED with no error at all is not a refusal');
});

test('liftGuestHolds: 131042 gone and Meta says LIMITED with the calling codes only → both numbers are released', async () => {
  graph.A = () => ({ health_status: NORMAL, id: 'A' }); graph.B = () => ({ health_status: NORMAL, id: 'B' });
  const env = envOf({ 'wacap:A': HELD(), 'wacap:B': HELD(), 'wacapn:A': '2' });
  assert.equal(await _liftGuestHolds(env), 2);
  assert.ok(!env.RATE.m.has('wacap:A') && !env.RATE.m.has('wacap:B'));
});

test('liftGuestHolds keeps the hold: 131042 still there, BLOCKED, cap text, unknown code, unreadable answer, backoff not over', async () => {
  for (const [name, hs] of [['131042', UNPAID], ['blocked', BLOCKED], ['cap text', CAPTEXT], ['unknown code', UNKNOWN]]) {
    graph.A = () => ({ health_status: hs }); graph.B = () => ({ health_status: hs });
    const env = envOf({ 'wacap:A': HELD() });
    assert.equal(await _liftGuestHolds(env), 0, name); assert.ok(env.RATE.m.has('wacap:A'), name);
  }
  graph.A = () => new Response('oops', { status: 500 });
  const e1 = envOf({ 'wacap:A': HELD() }); assert.equal(await _liftGuestHolds(e1), 0); assert.ok(e1.RATE.m.has('wacap:A'), 'unreadable');
  graph.A = () => ({ health_status: NORMAL });
  const e2 = envOf({ 'wacap:A': HELD(), 'wacapuntil:A': String(Date.now() + 600e3) });
  asked = [];
  assert.equal(await _liftGuestHolds(e2), 0); assert.ok(e2.RATE.m.has('wacap:A'), 'backoff first, health second');
  assert.equal(asked.length, 0, 'inside the backoff Meta is not even asked');
});

test('the brain probe (health mode) uses the same rule as the pacer: LIMITED-benign passes, 131042 fails', async () => {
  graph.A = () => ({ health_status: NORMAL });
  const ok = await _brainWaProbe(envOf(), 'A'); assert.equal(ok.ok, true); assert.equal(ok.mode, 'health'); assert.match(ok.detail, /can_send_message=LIMITED/);
  graph.A = () => ({ health_status: UNPAID });
  const no = await _brainWaProbe(envOf(), 'A'); assert.equal(no.ok, false); assert.match(no.detail, /131042/);
  graph.A = () => ({});
  assert.equal((await _brainWaProbe(envOf(), 'A')).ok, false, 'no health_status → keep');
});

/* It is NOT proven that health_status shows a 131042 refusal (20/12: it read LIMITED from the morning on). A release
   that Meta refuses again costs the guests of that burst a cap strike, dead on the 4th: so LIMITED releases are bounded. */
test('releaseDecision: LIMITED-benign releases only while the number was refused at most twice in 24 h; AVAILABLE always; the counter is kept after a LIMITED release', () => {
  assert.equal(MAX_BLIND_RELEASES, 2);
  for (const hits of [0, 1, 2]) { const d = releaseDecision(NORMAL, hits); assert.equal(d.ok, true, 'hits ' + hits); assert.equal(d.keep_count, true); }
  for (const hits of [3, 4, 9]) { const d = releaseDecision(NORMAL, hits); assert.equal(d.ok, false, 'hits ' + hits); assert.equal(d.why, 'refused-after-release'); }
  const a = releaseDecision(AVAILABLE, 9); assert.equal(a.ok, true); assert.equal(a.keep_count, false);
  assert.equal(releaseDecision(UNPAID, 0).ok, false); assert.equal(releaseDecision(null, 0).ok, false);
});

test('liftGuestHolds: refused 3 times in 24 h and Meta still says LIMITED-benign → the hold stays (no 4th strike for the guests); AVAILABLE still releases', async () => {
  graph.A = () => ({ health_status: NORMAL });
  const env = envOf({ 'wacap:A': HELD(), 'wacapn:A': '3' });
  assert.equal(await _liftGuestHolds(env), 0); assert.ok(env.RATE.m.has('wacap:A'));
  const p = await _brainWaProbe(env, 'A'); assert.equal(p.ok, false, 'the brain probe says the same'); assert.match(p.detail, /נדחה 3 פעמים/);
  graph.A = () => ({ health_status: AVAILABLE });
  assert.equal(await _liftGuestHolds(env), 1); assert.ok(!env.RATE.m.has('wacap:A'));
  assert.equal(env.RATE.m.get('wacapn:A'), '3', 'the pacer never clears the refusal counter');
  graph.A = () => ({ health_status: NORMAL });
  assert.equal((await _brainWaProbe(envOf({ 'wacapn:A': '1' }), 'A')).keep_count, true);
});

/* ── 2. the limit ──────────────────────────────────────────────────────── */
test('metaLimit: the new field wins, TIER_2K is known, nothing → unknown (never 250)', () => {
  assert.deepEqual(metaLimit({ [LIMIT_FIELD]: 'TIER_10K' }), { tier: 'TIER_10K', limit: 10000, unlimited: false, source: LIMIT_FIELD });
  assert.equal(metaLimit({ [LIMIT_FIELD]: 'TIER_2K' }).limit, 2000);
  assert.equal(metaLimit({ messaging_limit_tier: 'TIER_1K' }).limit, 1000);
  assert.deepEqual(metaLimit({ quality_rating: 'GREEN', display_phone_number: 'x' }), { tier: 'unknown', limit: null, unlimited: false, source: 'none' });
  assert.deepEqual(metaLimit({ [LIMIT_FIELD]: 'TIER_NEW' }), { tier: 'TIER_NEW', limit: null, unlimited: false, source: LIMIT_FIELD }, 'a tier name we do not know is shown as is, with no number');
  const u = metaLimit({ [LIMIT_FIELD]: 'TIER_UNLIMITED' }); assert.equal(u.unlimited, true); assert.equal(u.limit, null);
});

test('graphPhone: asks for the limit field; if Meta refuses the request it asks again without it, so quality is not lost', async () => {
  graph.A = f => f.includes(LIMIT_FIELD) ? new Response('{"error":{"code":100}}', { status: 400 }) : { quality_rating: 'GREEN' };
  const diag = {};
  assert.deepEqual(await graphPhone('A', 't', 'quality_rating', fetch, diag), { quality_rating: 'GREEN' });
  assert.equal(asked.length, 2); assert.deepEqual(diag, { limit_field_error: { status: 400, code: 100, message: '' } }, 'Meta\'s refusal is kept for the screen');
  graph.A = () => ({ [LIMIT_FIELD]: 'TIER_10K', quality_rating: 'GREEN' });
  assert.equal((await graphPhone('A', 't', 'quality_rating'))[LIMIT_FIELD], 'TIER_10K');
});

const capStatus = async (env) => (await worker.fetch(new Request('https://go.ishur.io/api/cap-status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ admin_key: 'k' }) }), env, { waitUntil: () => {}, passThroughOnException: () => {} })).json();

test('/api/cap-status: Meta gives no limit field (the 20/12 answer) → tier "unknown", limit null, no invented 250', async () => {
  graph.A = () => ({ quality_rating: 'GREEN', display_phone_number: '+972 A', id: 'A' }); graph.B = () => ({ quality_rating: 'GREEN', display_phone_number: '+972 B', id: 'B' });
  const j = await capStatus(envOf());
  assert.equal(j.tier, 'unknown'); assert.equal(j.limit, null); assert.equal(j.limit_known, false); assert.equal(j.left, null); assert.equal(j.frees_at, null); assert.equal(j.limit_source, 'none');
  assert.ok(!JSON.stringify({ tier: j.tier, limit: j.limit }).includes('250'));
  graph.A = f => f.includes(LIMIT_FIELD) ? new Response('{"error":{"code":100,"message":"(#100) Tried accessing nonexisting field"}}', { status: 400 }) : { quality_rating: 'GREEN', id: 'A' };
  const j2 = await capStatus(envOf());
  assert.equal(j2.tier, 'unknown'); assert.equal(j2.graph.A.limit_field_error.code, 100); assert.match(j2.graph.A.limit_field_error.message, /nonexisting field/); assert.equal(j2.graph.A.quality_rating, 'GREEN');
});

test('/api/cap-status: the portfolio field says TIER_10K → 10,000, with the raw health and the release verdict per number', async () => {
  graph.A = () => ({ [LIMIT_FIELD]: 'TIER_10K', quality_rating: 'GREEN', health_status: NORMAL, id: 'A' }); graph.B = () => ({ [LIMIT_FIELD]: 'TIER_10K', quality_rating: 'GREEN', health_status: UNPAID, id: 'B' });
  const env = envOf({ 'wacap:B': HELD() });
  const j = await capStatus(env);
  assert.equal(j.tier, 'TIER_10K'); assert.equal(j.limit, 10000); assert.equal(j.limit_known, true); assert.equal(j.limit_source, LIMIT_FIELD); assert.equal(j.left, 10000);
  assert.equal(j.graph.A.health_status.can_send_message, 'LIMITED'); assert.deepEqual(j.graph.A.hold_release, { ok: true, why: 'limited-benign', codes: ['141010', '138024', '138025'], refused_24h: 0 }); assert.equal(j.graph.A.held, false);
  assert.equal(j.graph.B.hold_release.ok, false); assert.equal(j.graph.B.held, true);
});

test('waCapInfo: reads the portfolio field (one shared limit, not a sum), caches the tier per number; no field → null and nothing cached', async () => {
  graph.A = () => ({ [LIMIT_FIELD]: 'TIER_10K', quality_rating: 'GREEN', display_phone_number: 'a' }); graph.B = () => ({ [LIMIT_FIELD]: 'TIER_10K', quality_rating: 'YELLOW', display_phone_number: 'b' });
  const env = envOf({}, { GUEST_CAP_SCOPE: 'number' });
  const c = await _waCapInfo(env);
  assert.equal(c.tier, 'TIER_10K'); assert.equal(c.limit, 10000, 'shared by the portfolio: 10,000, not 20,000'); assert.equal(c.source, LIMIT_FIELD);
  assert.deepEqual(c.numbers.map(n => [n.id, n.tier]), [['A', 'TIER_10K'], ['B', 'TIER_10K']]);
  const cap = await guestCapacity(envOf({ 'wa:cap': JSON.stringify(c) }));
  assert.equal(cap.limit, 10000, 'the scheduler reads the same tier'); assert.equal(cap.remaining, 10000 - 20, 'minus the shared margin');
  graph.A = () => ({ quality_rating: 'GREEN' }); graph.B = () => ({ quality_rating: 'GREEN' });
  const e2 = envOf(); assert.equal(await _waCapInfo(e2), null); assert.ok(!e2.RATE.m.has('wa:cap'));
});

/* ── 3. the day plan ───────────────────────────────────────────────────── */
const TOK = '279b82f8-a688-4285-af9b-4394e770db89';
const ADDON = JSON.stringify({ at: '2026-12-15T10:00:00.000Z', start: '2026-12-27', scope: 'unanswered' });
const guests = (n, over = {}) => Array.from({ length: n }, (_, i) => ({ guest_id: 'G-' + i, token: TOK, event_name: 'אירוע בדיקה', event_date: '2027-01-05', plan: 'pro', max_tries: 2, capped: false, tries: 1, rsvp: '', ...over }));
const planBase = (over = {}) => ({ period: 'month', today: '2026-12-20', now: Date.parse('2026-12-20T10:00:00Z'), send_window: { open: true }, call_window: { open: true }, paused: false, next_tick_at: '2026-12-20T10:10:00.000Z',
  events: [{ token: TOK, name: 'אירוע בדיקה', date: '2027-01-05', time: '19:30', occasion: 'בר מצווה' }], ...over });
const items = p => p.days.flatMap(d => d.items).filter(i => i.kind === 'call');

test('day plan: an add-on that starts on 27/12 is not planned for 20/12 — 47 guests past the plan\'s own tries land on 27/12', () => {
  const q = guests(47);
  assert.ok(q.every(g => !addonDialOk(ADDON, g, '2026-12-20')), 'the dispatcher does not dial them today');
  const cards = roundCards({ queue: q, raw: null, today: '2026-12-20', gates: { window: { open: true } }, perEvent: {}, capacityLeft: 60, addons: new Set([TOK]), addonRecs: { [TOK]: ADDON } });
  assert.equal(cards[0].queued, 0); assert.equal(cards[0].remaining_today, 0); assert.equal(cards[0].addon_wait, 47); assert.equal(cards[0].addon_start, '2026-12-27'); assert.equal(cards[0].will_dial, false);
  const p = composePlan(planBase({ call_rounds: { events: cards } }));
  const rows = items(p);
  assert.ok(!rows.some(i => i.id === `call:279b82f8:2026-12-20`), 'no call row today');
  assert.ok(!rows.some(i => i.planned_at.slice(0, 10) < '2026-12-27'), 'and none before the start day');
  const r = rows.find(i => i.id === 'call:279b82f8:2026-12-27'); assert.ok(r, 'one row on the start day');
  assert.equal(r.planned_n, 47); assert.equal(r.done_n, 0); assert.equal(r.status, 'waiting'); assert.match(r.reason_he, /מתחיל ב-27\/12/);
});

test('day plan: on the start day itself, and with no add-on record, the round is planned for today as before', () => {
  const q = guests(5);
  const onDay = roundCards({ queue: q, raw: null, today: '2026-12-27', gates: { window: { open: true } }, perEvent: {}, capacityLeft: 60, addons: new Set([TOK]), addonRecs: { [TOK]: ADDON } })[0];
  assert.equal(onDay.queued, 5); assert.equal(onDay.addon_wait, 0); assert.equal(onDay.will_dial, true);
  const none = roundCards({ queue: q, raw: null, today: '2026-12-20', gates: { window: { open: true } }, perEvent: {}, capacityLeft: 60 })[0];
  assert.equal(none.queued, 5); assert.equal(none.remaining_today, 5);
  const p = composePlan(planBase({ period: 'today', call_rounds: { events: [none] } }));
  assert.equal(items(p).find(i => i.id === 'call:279b82f8:2026-12-20').planned_n, 5);
});

test('day plan: a mixed event — guests still inside the plan\'s own tries stay on today, the add-on guests wait; client-decides with no day gets no day; outside the audience is not queued', () => {
  const q = [...guests(3, { plan: 'premium', tries: 1 }), ...guests(4, { plan: 'premium', tries: 3 }).map((g, i) => ({ ...g, guest_id: 'H-' + i }))];
  const c = roundCards({ queue: q, raw: null, today: '2026-12-20', gates: { window: { open: true } }, perEvent: {}, capacityLeft: 60, addons: new Set([TOK]), addonRecs: { [TOK]: ADDON } })[0];
  assert.equal(c.queued, 3); assert.equal(c.remaining_today, 3); assert.equal(c.addon_wait, 4);
  const p = composePlan(planBase({ call_rounds: { events: [c] } }));
  assert.equal(items(p).find(i => i.id === 'call:279b82f8:2026-12-20').planned_n, 3);
  assert.equal(items(p).find(i => i.id === 'call:279b82f8:2026-12-27').planned_n, 4);
  const cd = roundCards({ queue: guests(6), raw: null, today: '2026-12-20', gates: { window: { open: true } }, perEvent: {}, capacityLeft: 60, addons: new Set([TOK]), addonRecs: { [TOK]: JSON.stringify({ at: '2026-12-15T10:00:00.000Z', client_decides: true }) } })[0];
  assert.equal(cd.queued, 0); assert.equal(cd.addon_wait, 6); assert.equal(cd.addon_start, '');
  assert.equal(items(composePlan(planBase({ call_rounds: { events: [cd] } }))).length, 0, 'no day until the client picks one');
  const aud = roundCards({ queue: guests(2, { rsvp: 'מגיע' }), raw: null, today: '2026-12-28', gates: { window: { open: true } }, perEvent: {}, capacityLeft: 60, addons: new Set([TOK]), addonRecs: { [TOK]: ADDON } })[0];
  assert.equal(aud.queued, 0); assert.equal(aud.addon_wait, 0);
});

test('day plan: leftovers and the add-on start on the same day make ONE row (no duplicate id)', () => {
  const c = { tok8: '279b82f8', name: 'אירוע בדיקה', date: '2027-01-05', queued: 5, remaining_today: 2, dialed_today: 0, answered_today: 0, outcomes_today: {}, will_dial: true, why: [], addon_wait: 4, addon_start: '2026-12-21' };
  const rows = items(composePlan(planBase({ call_rounds: { events: [c] } })));
  const on21 = rows.filter(i => i.id === 'call:279b82f8:2026-12-21');
  assert.equal(on21.length, 1); assert.equal(on21[0].planned_n, 3 + 4);
  assert.equal(new Set(rows.map(i => i.id)).size, rows.length, 'every id once');
});
