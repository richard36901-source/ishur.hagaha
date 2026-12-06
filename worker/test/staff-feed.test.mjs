import test from 'node:test';
import assert from 'node:assert/strict';
import { emit, readFeed, pick, handleStaffFeed, taskAssigned, leadNew, saleClosed, noMoney, firstName, KEY, MAX, FRESH_MS } from '../staff-feed.js';
import { handleTeam } from '../teamissues.js';

const kv = () => { const m = new Map(); return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); }, list: async () => ({ keys: [], list_complete: true }) }; };
const T0 = Date.parse('2026-12-07T12:00:00+02:00');
const d = (over = {}) => ({ okJson: (o) => o, deny: (st, error) => ({ denied: st, error }), isAdmin: (env, k) => k === 'K', ...over });
const req = (body, email) => new Request('https://x/api/staff-feed', { method: 'POST', headers: email ? { 'x-ishur-user': email } : {}, body: JSON.stringify(body) });
const people = { getUser: async (env, e) => ({ email: e, role: e === 'boss@x.io' ? 'owner' : 'staff', active: e !== 'gone@x.io' }),
  rolesOf: async (env, u) => ((u.email || u) === 'sales@x.io' ? ['sales'] : (u.email || u) === 'boss@x.io' ? ['dev', 'admin'] : ['staff']),
  accessOf: async (request) => { const e = request.headers.get('x-ishur-user'); return { me: { email: e }, owner: e === 'boss@x.io' }; } };
const poll = (env, email, cursor, now) => handleStaffFeed(req({ admin_key: 'K', cursor }, email), env, '', d({ ...people, now }));

test('one KV value holds the feed, capped at the last 50, with a number that only grows', async () => {
  const env = { RATE: kv() };
  for (let i = 0; i < MAX + 7; i++) assert.ok((await emit(env, { kind: 'lead', id: 'lead:m' + i, for: 'leads', title: 'ליד חדש', body: 'x' }, { now: T0 })).ok);   /* the same clock for all: n still grows */
  const ev = await readFeed(env);
  assert.equal(env.RATE.m.size, 1); assert.ok(env.RATE.m.has(KEY)); assert.equal(ev.length, MAX); assert.equal(ev[0].id, 'lead:m7');
  for (let i = 1; i < ev.length; i++) assert.ok(ev[i].n > ev[i - 1].n);
});
test('the same thing is stored once; a bad event is refused; an emit never throws', async () => {
  const env = { RATE: kv() };
  assert.equal((await leadNew(env, '123', 'דנה', 'חתונה', { now: T0 })).ok, true);
  assert.equal((await leadNew(env, 123, 'דנה', '', { now: T0 + 5 })).why, 'seen');
  assert.equal((await emit(env, { kind: 'nope', id: 'a', for: 'all' })).why, 'bad-event');
  assert.equal((await emit(env, { kind: 'lead', id: 'a', for: 'not an address' })).why, 'bad-event');
  assert.equal((await leadNew(env, '', 'x')).ok, false);
  assert.equal((await emit({ RATE: { get: async () => { throw new Error('kv'); }, put: async () => { throw new Error('kv'); } } }, { kind: 'lead', id: 'a', for: 'all' })).ok, false);
  assert.equal((await emit({}, { kind: 'lead', id: 'a', for: 'all' })).ok, false);
  const [e] = await readFeed(env); assert.equal(e.url, '/next/leads.html#lead=m123'); assert.equal(e.body, 'דנה · חתונה'); assert.equal(e.for, 'leads');
});
test('text is cleaned, a link outside the back office is dropped, the amount is kept apart from the text', async () => {
  const env = { RATE: kv() };
  await emit(env, { kind: 'lead', id: 'x1', for: 'all', title: '<b>שלום</b>', body: 'a\nb', url: 'https://evil.example/x' }, { now: T0 });
  await emit(env, { kind: 'lead', id: 'x2', for: 'all', title: 't', body: 'b', url: '/next/leads.html#lead=m5' }, { now: T0 });
  await saleClosed(env, { ref: 'R1', name: 'דנה כהן', what: '300 מוזמנים פרמיום · ₪1,290', sum: '1290' }, { now: T0 });
  const ev = await readFeed(env);
  assert.ok(!/[<>\n]/.test(ev[0].title + ev[0].body)); assert.equal(ev[0].url, ''); assert.equal(ev[1].url, '/next/leads.html#lead=m5');
  assert.equal(ev[2].kind, 'sale'); assert.equal(ev[2].for, 'all'); assert.equal(ev[2].body, 'דנה · 300 מוזמנים פרמיום'); assert.equal(ev[2].amount, '1290');
  assert.ok(!/1290|1,290|₪|כהן/.test(ev[2].title + ev[2].body));
  assert.equal(noMoney('תוספת: 2 דיילות לאירוע · נסיעות 250 · 1a2b3c4d'), 'תוספת: 2 דיילות לאירוע · נסיעות');
  assert.equal(noMoney('שליחה נוספת 149 ש"ח'), 'שליחה נוספת'); assert.equal(firstName('  רון  לוי '), 'רון');
});
test('the shared key alone is nobody: no events; a wrong key is refused', async () => {
  const env = { RATE: kv() }; await saleClosed(env, { ref: 'R1', name: 'דנה', what: 'בסיס', sum: '500' }, { now: T0 });
  const r = await handleStaffFeed(req({ admin_key: 'K', cursor: 1 }), env, '', d({ ...people, now: T0 + 1000 }));
  assert.equal(r.signed_in, false); assert.deepEqual(r.events, []);
  assert.equal((await handleStaffFeed(req({ admin_key: 'bad', cursor: 1 }, 'boss@x.io'), env, '', d(people))).denied, 403);
  assert.equal((await handleStaffFeed(req({ admin_key: 'K' }, 'boss@x.io'), {}, '', d(people))).denied, 503);
});
test('the first poll (no cursor) returns where the end is and no old event; the next poll returns only what came after', async () => {
  const env = { RATE: kv() }; await leadNew(env, '1', 'ישן', '', { now: T0 });
  const first = await poll(env, 'sales@x.io', undefined, T0 + 1000);
  assert.deepEqual(first.events, []); assert.ok(first.cursor >= T0);
  assert.deepEqual((await poll(env, 'sales@x.io', first.cursor, T0 + 2000)).events, []);
  await leadNew(env, '2', 'חדש', '', { now: T0 + 3000 });
  const next = await poll(env, 'sales@x.io', first.cursor, T0 + 4000);
  assert.deepEqual(next.events.map(e => e.id), ['lead:m2']); assert.ok(next.cursor > first.cursor);
  assert.deepEqual((await poll(env, 'sales@x.io', next.cursor, T0 + 5000)).events, []);
  /* an empty feed: the cursor is the clock, and a cursor ahead of the feed's end is reset, not trusted */
  const empty = { RATE: kv() }; assert.equal((await poll(empty, 'sales@x.io', undefined, T0)).cursor, T0);
  assert.deepEqual((await poll(env, 'sales@x.io', T0 + 9e9, T0 + 6000)).events, []);
});
test('who gets what: a task only its assignee, a lead only who works leads, a sale everyone signed in', async () => {
  const env = { RATE: kv() }; const c = T0 - 1;
  await emit(env, { kind: 'lead', id: 'seed', for: 'nobody@x.io', title: 's' }, { now: T0 - 5 });
  await taskAssigned(env, { id: 't1', title: 'לבדוק רשימה', opener: 'boss@x.io', assignee: 'Rep@x.io' }, { now: T0 });
  await leadNew(env, '9', 'דנה', '', { now: T0 + 1 });
  await saleClosed(env, { ref: 'R9', name: 'דנה', what: 'פרמיום', sum: '990' }, { now: T0 + 2 });
  await saleClosed(env, { ref: 'R10', name: 'רון', what: 'סבב שיחות', sum: '149', upgrade: true }, { now: T0 + 3 });
  const ids = async e => (await poll(env, e, c, T0 + 1000)).events.map(x => x.id);
  assert.deepEqual(await ids('rep@x.io'), ['task:t1', 'sale:R9', 'upgrade:R10']);
  assert.deepEqual(await ids('sales@x.io'), ['lead:m9', 'sale:R9', 'upgrade:R10']);
  assert.deepEqual(await ids('boss@x.io'), ['lead:m9', 'sale:R9', 'upgrade:R10']);   /* admin opens every page, leads too */
  assert.deepEqual(await ids('other@x.io'), ['sale:R9', 'upgrade:R10']);
  assert.equal((await poll(env, 'gone@x.io', c, T0 + 1000)).signed_in, false);
  assert.equal((await taskAssigned(env, { id: 't2', title: 'x', opener: 'a@x.io', assignee: 'A@x.io' })).why, 'own-task');
});
test('money: only the owner gets the amount; nobody else sees a number anywhere in the answer', async () => {
  const env = { RATE: kv() }; await emit(env, { kind: 'lead', id: 'seed', for: 'nobody@x.io', title: 's' }, { now: T0 - 5 });
  await saleClosed(env, { ref: 'R1', name: 'דנה כהן', what: '300 מוזמנים פרמיום', sum: '1290' }, { now: T0 });
  const boss = await poll(env, 'boss@x.io', T0 - 1, T0 + 1000), rep = await poll(env, 'sales@x.io', T0 - 1, T0 + 1000);
  assert.equal(boss.events[0].amount, '1290');
  assert.equal(rep.events.length, 1); assert.ok(!('amount' in rep.events[0])); assert.ok(!/1290/.test(JSON.stringify(rep)));
  /* the lookup failing or answering "not the owner" keeps the amount back */
  const r2 = await handleStaffFeed(req({ admin_key: 'K', cursor: T0 - 1 }, 'boss@x.io'), env, '', d({ ...people, accessOf: async () => { throw new Error('x'); }, now: T0 + 1000 }));
  assert.ok(!/1290/.test(JSON.stringify(r2)));
  assert.ok(!pick(await readFeed(env), { email: 'a@x.io', cursor: 0, now: T0 })[0].amount);
});
test('an event older than 15 minutes is not shown, and one poll returns at most 5', async () => {
  const env = { RATE: kv() }; await emit(env, { kind: 'lead', id: 'seed', for: 'nobody@x.io', title: 's' }, { now: T0 - 5 });
  for (let i = 0; i < 8; i++) await saleClosed(env, { ref: 'S' + i, name: 'א', what: 'ב' }, { now: T0 + i });
  assert.deepEqual((await poll(env, 'rep@x.io', T0 - 1, T0 + 1000)).events.map(e => e.id), ['sale:S3', 'sale:S4', 'sale:S5', 'sale:S6', 'sale:S7']);
  assert.deepEqual((await poll(env, 'rep@x.io', T0 - 1, T0 + FRESH_MS + 100)).events, []);
});
test('a quiet poll is one KV read and no lookup of the person', async () => {
  const env = { RATE: kv() }; await leadNew(env, '1', 'א', '', { now: T0 });
  let reads = 0, looks = 0; const g = env.RATE.get; env.RATE.get = async k => { reads++; return g(k); };
  const dd = d({ getUser: async () => { looks++; return null; }, rolesOf: async () => { looks++; return []; }, accessOf: async () => { looks++; return null; }, now: T0 + 1000 });
  const end = (await readFeed(env))[0].n; reads = 0;
  await handleStaffFeed(req({ admin_key: 'K', cursor: end }, 'rep@x.io'), env, '', dd);
  assert.equal(reads, 1); assert.equal(looks, 0);
});
test('creating a team task writes one event for the assignee (teamissues.js), none when I assign to myself', async () => {
  const env = { RATE: kv(), ADMIN_KEY: 'K' };
  await env.RATE.put('user:boss@x.io', JSON.stringify({ email: 'boss@x.io', name: 'בוס', role: 'owner', active: true }));
  await env.RATE.put('user:rep@x.io', JSON.stringify({ email: 'rep@x.io', name: 'רותם', role: 'user', pages: [], active: true }));
  const dd = { okJson: o => o, deny: (st, error) => ({ denied: st, error }), isAdmin: (e, k) => k === 'K', slackSend: async () => true, logEvent: async () => {}, listEvents: async () => [] };
  const call = (body, email) => handleTeam(new Request('https://x/api/team', { method: 'POST', headers: { 'x-ishur-user': email }, body: JSON.stringify({ admin_key: 'K', ...body }) }), env, '', dd);
  const team = (await call({ op: 'me' }, 'boss@x.io')).team || [];
  const other = team.map(t => t.email).find(e => e !== 'boss@x.io');
  assert.ok(other, 'the fixture needs a second team member: ' + JSON.stringify(team));
  const r = await call({ action: 'create', type: Object.keys((await call({ op: 'me' }, 'boss@x.io')).types)[0], title: 'לבדוק את הרשימה', text: 'x', assignee: other }, 'boss@x.io');
  assert.ok(r.item && r.item.id, JSON.stringify(r));
  let ev = await readFeed(env);
  assert.equal(ev.length, 1); assert.equal(ev[0].id, 'task:' + r.item.id); assert.equal(ev[0].for, other); assert.equal(ev[0].kind, 'task'); assert.equal(ev[0].body, 'לבדוק את הרשימה');
  await call({ action: 'create', type: r.item.type, title: 'משימה לעצמי', text: 'x', assignee: 'boss@x.io' }, 'boss@x.io');
  ev = await readFeed(env); assert.equal(ev.length, 1);
});

/* ── the real Worker with the real sign-in gate in front ── */
import worker from '../index.js';
import { createSession } from '../auth.js';
import { quietRead } from '../team-log.js';
test('worker + gate: a Google session gets its events (the amount only for the owner); the raw key is nobody; a spoofed header is dropped; the poll is a quiet read', async () => {
  const env = { RATE: kv(), ADMIN_KEY: 'k' };
  await env.RATE.put('user:boss@x.io', JSON.stringify({ email: 'boss@x.io', name: 'בוס', role: 'owner', pages: 'all', active: true }));
  await env.RATE.put('user:rep@x.io', JSON.stringify({ email: 'rep@x.io', name: 'רותם', role: 'user', pages: [], active: true }));
  const now = Date.now();
  await emit(env, { kind: 'lead', id: 'seed', for: 'nobody@x.io', title: 's' }, { now: now - 5000 });
  await saleClosed(env, { ref: 'G1', name: 'דנה כהן', what: '300 מוזמנים פרמיום', sum: '1290' }, { now: now - 1000 });
  await leadNew(env, '55', 'רון', 'חתונה', { now: now - 900 });
  const wctx = { waitUntil: () => {}, passThroughOnException: () => {} };
  const ask = async (key, headers = {}) => { const r = await worker.fetch(new Request('https://go.ishur.io/api/staff-feed', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://ishur.io', ...headers }, body: JSON.stringify({ admin_key: key, cursor: now - 4000 }) }), env, wctx); return { st: r.status, j: await r.json() }; };
  const boss = await ask(await createSession(env, 'boss@x.io'));
  assert.equal(boss.st, 200, JSON.stringify(boss.j)); assert.equal(boss.j.signed_in, true);
  assert.deepEqual(boss.j.events.map(e => e.id), ['sale:G1', 'lead:m55']); assert.equal(boss.j.events[0].amount, '1290');
  const rep = await ask(await createSession(env, 'rep@x.io'));
  assert.equal(rep.st, 200, JSON.stringify(rep.j)); assert.deepEqual(rep.j.events.map(e => e.id), ['sale:G1']);   /* no leads page → no lead; no amount */
  assert.ok(!/1290/.test(JSON.stringify(rep.j)));
  const raw = await ask('k'); assert.equal(raw.j.signed_in, false); assert.deepEqual(raw.j.events, []);
  const spoof = await ask('k', { 'x-ishur-user': 'boss@x.io' }); assert.equal(spoof.j.signed_in, false); assert.deepEqual(spoof.j.events, []);
  assert.equal((await ask('nope')).st, 403);
  assert.equal(quietRead('/api/staff-feed', { admin_key: 'k', cursor: 5 }), true);
});
