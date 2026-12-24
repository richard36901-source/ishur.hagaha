import test from 'node:test';
import assert from 'node:assert/strict';
import { inHours, ilAt, overlapToday, connected, talk, paid, autoOffAt, maskPhone, handleCc, ccAutoOff, addTalk, ilDay } from '../cc.js';

const T = iso => Date.parse(iso);            /* December: Israel is UTC+2 */
const kv = (init = {}) => { const m = new Map(Object.entries(init)), meta = new Map();
  return { m, meta, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v, o) => { m.set(k, v); if (o && o.metadata) meta.set(k, o.metadata); }, delete: async k => { m.delete(k); meta.delete(k); },
    list: async ({ prefix }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name, metadata: meta.get(name) })), list_complete: true }) }; };
const deps = (posts = [], now) => ({ okJson: (o) => o, deny: (s, e) => ({ denied: s, error: e }), isAdmin: (_e, k) => k === 'K', slackPost: async (_e, t) => { posts.push(t); }, logEvent: async () => {}, now: () => now });
const req = (body, user) => ({ json: async () => body, headers: { get: h => (h.toLowerCase() === 'x-ishur-user' ? user || '' : '') } });
const AGENT = { 'caller:972521111111': JSON.stringify({ name: 'דנה בדיקה', email: 'dana@example.com', active: true }) };

test('answer hours: Sun–Thu 10:30–18:00 Israel time', () => {
  assert.equal(inHours(T('2026-12-24T08:29:00Z')), false);   /* Thu 10:29 */
  assert.equal(inHours(T('2026-12-24T08:30:00Z')), true);    /* Thu 10:30 */
  assert.equal(inHours(T('2026-12-24T15:59:00Z')), true);    /* Thu 17:59 */
  assert.equal(inHours(T('2026-12-24T16:00:00Z')), false);   /* Thu 18:00 */
  assert.equal(inHours(T('2026-12-25T10:00:00Z')), false);   /* Fri 12:00 */
  assert.equal(inHours(T('2026-12-26T10:00:00Z')), false);   /* Sat */
});
test('ilAt gives the UTC moment of an Israel wall-clock minute of the same day', () => {
  assert.equal(ilAt(T('2026-12-24T13:17:42.500Z'), 18 * 60), T('2026-12-24T16:00:00Z'));
  assert.equal(ilAt(T('2026-12-24T13:17:42.500Z'), 0), T('2026-12-23T22:00:00Z'));
});
test('connected time: closed shifts, the open one, and only today\'s part counts for today', () => {
  const now = T('2026-12-24T12:00:00Z');                       /* Thu 14:00 */
  const shifts = [{ in: T('2026-12-23T08:00:00Z'), out: T('2026-12-23T10:00:00Z') }, { in: T('2026-12-23T21:00:00Z'), out: T('2026-12-23T23:00:00Z') }];
  const c = connected(shifts, { in: T('2026-12-24T11:00:00Z') }, now);
  assert.equal(c.month_ms, (2 + 2 + 1) * 3600e3);
  assert.equal(c.today_ms, 2 * 3600e3);                        /* 00:00–01:00 Israel of the night shift + the open hour */
  assert.equal(overlapToday(T('2026-12-23T08:00:00Z'), T('2026-12-23T10:00:00Z'), now), 0);
});
test('an open shift never counts past the 12-hour cap', () => {
  const c = connected([], { in: T('2026-12-22T00:00:00Z') }, T('2026-12-24T12:00:00Z'));
  assert.equal(c.month_ms, 12 * 3600e3);
});
test('talk time and paid time: paid is talk plus the margin before and after each call; no margin set = no paid figure', () => {
  const now = T('2026-12-24T12:00:00Z');
  const t = talk({ '2026-12-23': { s: 600, n: 2 }, '2026-12-24': { s: 300, n: 1 } }, now);
  assert.deepEqual(t, { today_s: 300, today_n: 1, month_s: 900, month_n: 3 });
  assert.equal(paid(900, 3, 2), 900 + 3 * 2 * 2 * 60);
  assert.equal(paid(900, 3, 0), 900);
  assert.equal(paid(900, 3, null), null);
  assert.equal(paid(900, 3, ''), null);
});
test('auto-off: only after the hours ended, only for a shift that started before the end', () => {
  const on = T('2026-12-24T09:00:00Z');                        /* Thu 11:00 */
  assert.equal(autoOffAt(on, T('2026-12-24T15:50:00Z')), 0);   /* 17:50: still inside */
  assert.equal(autoOffAt(on, T('2026-12-24T16:05:00Z')), T('2026-12-24T16:00:00Z'));
  assert.equal(autoOffAt(T('2026-12-24T17:00:00Z'), T('2026-12-24T17:30:00Z')), 0);   /* turned on at 19:00 by hand: stays */
  assert.equal(autoOffAt(on, T('2026-12-25T09:00:00Z')), 0);   /* Friday: not an answer day, the 12h cap handles it */
  assert.equal(autoOffAt(0, T('2026-12-24T16:05:00Z')), 0);
});
test('the phone is shown masked', () => { assert.equal(maskPhone('972521111111'), '052•••••11'); });

test('/api/cc me: no signed-in agent → me null; a wrong key is refused', async () => {
  const env = { RATE: kv(AGENT) }, d = deps([], T('2026-12-24T12:00:00Z'));
  assert.deepEqual(await handleCc(req({ admin_key: 'K', action: 'me' }, ''), env, '', d), { ok: true, me: null });
  assert.equal((await handleCc(req({ admin_key: 'x', action: 'me' }, 'dana@example.com'), env, '', d)).denied, 403);
  assert.equal((await handleCc(req({ admin_key: 'K', action: 'avail', on: true }, 'other@example.com'), env, '', d)).error, 'not-an-agent');
});
test('/api/cc avail: on then off writes one shift, posts one Slack line each, and a repeat changes nothing', async () => {
  const posts = [], env = { RATE: kv(AGENT) };
  const t0 = T('2026-12-24T09:00:00Z'), t1 = T('2026-12-24T11:30:00Z');
  const a = await handleCc(req({ admin_key: 'K', action: 'avail', on: true }, 'dana@example.com'), env, '', deps(posts, t0));
  assert.equal(a.changed, true); assert.equal(a.me.on, true); assert.equal(a.me.phone, '052•••••11'); assert.equal(a.me.since, t0);
  const again = await handleCc(req({ admin_key: 'K', action: 'avail', on: true }, 'dana@example.com'), env, '', deps(posts, t0 + 60e3));
  assert.equal(again.changed, false);
  const b = await handleCc(req({ admin_key: 'K', action: 'avail', on: false }, 'dana@example.com'), env, '', deps(posts, t1));
  assert.equal(b.changed, true); assert.equal(b.me.on, false);
  assert.equal(b.me.today.connected_ms, 2.5 * 3600e3); assert.equal(b.me.month.connected_ms, 2.5 * 3600e3);
  assert.equal(posts.length, 2);
  assert.match(posts[0], /דנה בדיקה זמינה לשיחות/); assert.match(posts[0], /052•••••11/);
  assert.match(posts[1], /דנה בדיקה לא זמינה לשיחות/); assert.match(posts[1], /2:30 שעות/);
  assert.equal(env.RATE.m.has('callshift:972521111111'), false);
  assert.equal([...env.RATE.m.keys()].filter(k => k.startsWith('callshiftlog:2026-12:972521111111:')).length, 1);
  const off2 = await handleCc(req({ admin_key: 'K', action: 'avail', on: false }, 'dana@example.com'), env, '', deps(posts, t1 + 60e3));
  assert.equal(off2.changed, false); assert.equal(posts.length, 2);
});
test('talk seconds are counted per agent per Israel day and shown in the state', async () => {
  const env = { RATE: kv(AGENT) }, now = T('2026-12-24T12:00:00Z');
  await addTalk(env, '972521111111', 125, now); await addTalk(env, '972521111111', 60, now);
  await addTalk(env, 'not-a-phone', 60, now);
  assert.deepEqual(JSON.parse(env.RATE.m.get('cctalk:972521111111:' + ilDay(now))), { s: 185, n: 2 });
  const r = await handleCc(req({ admin_key: 'K', action: 'me' }, 'dana@example.com'), env, '', deps([], now));
  assert.equal(r.me.today.talk_s, 185); assert.equal(r.me.today.calls, 2); assert.equal(r.me.today.paid_s, null); assert.equal(r.me.margin_min, null);
  await env.RATE.put('ccset:pay_margin_min', '3');
  const r2 = await handleCc(req({ admin_key: 'K', action: 'me' }, 'dana@example.com'), env, '', deps([], now));
  assert.equal(r2.me.margin_min, 3); assert.equal(r2.me.month.paid_s, 185 + 2 * 2 * 3 * 60);
});
test('the cron turns an agent off at 18:00 with one Slack line; the switch ccset:auto_off stops it', async () => {
  const posts = [], on = T('2026-12-24T09:00:00Z'), now = T('2026-12-24T16:10:00Z');
  const env = { RATE: kv({ ...AGENT, 'callshift:972521111111': JSON.stringify({ in: on }) }) };
  const r = await ccAutoOff(env, deps(posts, now), now);
  assert.equal(r.closed, 1); assert.equal(env.RATE.m.has('callshift:972521111111'), false);
  const k = [...env.RATE.m.keys()].find(x => x.startsWith('callshiftlog:'));
  assert.deepEqual({ in: env.RATE.meta.get(k).in, out: env.RATE.meta.get(k).out }, { in: on, out: T('2026-12-24T16:00:00Z') });
  assert.equal(posts.length, 1); assert.match(posts[0], /כובה אוטומטית/);
  const env2 = { RATE: kv({ ...AGENT, 'callshift:972521111111': JSON.stringify({ in: on }), 'ccset:auto_off': 'off' }) };
  assert.equal((await ccAutoOff(env2, deps(posts, now), now)).closed, 0); assert.equal(env2.RATE.m.has('callshift:972521111111'), true);
});
