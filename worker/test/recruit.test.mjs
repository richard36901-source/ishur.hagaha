// node --test worker/test/recruit.test.mjs — 27/12 hostess recruiting (recruit.js): the public form, the flood guard,
// the workers area (status, areas, rating per event, events worked), who may open it, and the route through the Worker.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { CHANGE_ROUTES } from '../index.js';
import { parseApply, handleApply, handleCands, handleWeek, avgStars, cleanOff, cleanRepDays, cleanOffParts, enroll, STATUSES } from '../recruit.js';
import { rolesOf } from '../roles.js';
import { okJson, deny, isAdmin } from '../lib.js';

const OWNER = 'owner@example.com', STAFF = 'staff@example.com', P1 = '972501112233';
function kv(init = {}) { const m = new Map(Object.entries(init));
  return { m, get: async (k, t) => { if (!m.has(k)) return null; const v = m.get(k); return t === 'json' ? JSON.parse(v) : v; }, put: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }),
    getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: null }) }; }
const mkEnv = (extra = {}) => ({ ADMIN_KEY: 'k', RATE: kv({ ['user:' + OWNER]: JSON.stringify({ email: OWNER, role: 'owner', active: true }), ['user:' + STAFF]: JSON.stringify({ email: STAFF, role: 'staff', pages: ['sales'], active: true }), ...extra }) });
const posts = [];
const dA = { okJson, deny, slackPost: async (_e, t) => { posts.push(t); }, now: () => Date.parse('2026-12-27T11:00:00Z') };
const dC = { okJson, deny, isAdmin, rolesOf, now: () => Date.parse('2026-12-27T12:00:00Z') };
const apply = async (env, body, ip = '1.1.1.1') => (await handleApply(new Request('https://x/api/hostess-apply', { method: 'POST', headers: { 'cf-connecting-ip': ip }, body: JSON.stringify(body) }), env, '', dA)).json();
const cands = async (env, who, body, key = 'k') => { const r = await handleCands(new Request('https://x/api/hostess-cands', { method: 'POST', headers: who ? { 'x-ishur-user': who } : {}, body: JSON.stringify({ admin_key: key, ...body }) }), env, '', dC); return { status: r.status, ...(await r.json()) }; };
const FORM = { name: 'דנה בדיקה', phone: '050-111-2233', city: 'חולון', areas: ['מרכז', 'שפלה', 'ירח'], days: ['ה', 'מוצ״ש', 'x'], car: true, exp: 'מלצרות', note: 'זמינה מינואר' };

test('pure: the form is cleaned; a bad name or phone is named; unknown areas and days are dropped', () => {
  const p = parseApply(FORM);
  assert.deepEqual([p.phone, p.name, p.city, p.areas, p.days, p.car], [P1, 'דנה בדיקה', 'חולון', ['מרכז', 'שפלה'], ['ה', 'מוצ״ש'], true]); assert.equal('age' in p, false);
  assert.equal(parseApply({ name: 'ד', phone: '0501112233' }).error, 'name');
  assert.equal(parseApply({ name: 'דנה', phone: '03-5551234' }).error, 'phone');
  assert.equal(parseApply({ name: '<b>דנה</b> בדיקה', phone: '0501112233' }).name, 'b דנה /b בדיקה');
  assert.equal(avgStars([{ stars: 5 }, { stars: 4 }]), 4.5); assert.equal(avgStars([]), null);
});
test('the form: a new applicant is stored as "new" with one Slack line; a second send updates her and keeps status and ratings', async () => {
  const env = mkEnv(); posts.length = 0;
  assert.deepEqual(await apply(env, FORM), { ok: true });
  let r = JSON.parse(env.RATE.m.get('hcand:' + P1));
  assert.equal(r.status, 'new'); assert.equal(r.name, 'דנה בדיקה'); assert.equal(posts.length, 1); assert.match(posts[0], /דנה בדיקה/); assert.ok(!posts[0].includes('0501112233') && !posts[0].includes(P1), 'no phone in Slack');
  await cands(env, OWNER, { action: 'set', phone: P1, status: 'active' });
  await cands(env, OWNER, { action: 'rate', phone: P1, stars: 5, event: 'חתונת בדיקה' });
  await apply(env, { ...FORM, city: 'בת ים' });
  r = JSON.parse(env.RATE.m.get('hcand:' + P1));
  assert.equal(r.city, 'בת ים'); assert.equal(r.status, 'active'); assert.equal(r.ratings.length, 1); assert.equal(posts.length, 1, 'no second Slack line');
});
test('the form: a bad phone stores nothing; a real applicant is never lost to the hidden field or to a shared address', async () => {
  const env = mkEnv(); posts.length = 0;
  assert.deepEqual(await apply(env, { name: 'דנה בדיקה', phone: '123' }), { ok: false, field: 'phone' });
  assert.equal([...env.RATE.m.keys()].filter(k => k.startsWith('hcand:')).length, 0);
  assert.deepEqual(await apply(env, { ...FORM, website: 'http://x' }), { ok: true });
  assert.equal(JSON.parse(env.RATE.m.get('hcand:' + P1)).flag, 'hp'); assert.equal(posts.length, 0, 'a doubtful record makes no Slack line');
  for (let i = 0; i < 9; i++) assert.equal((await apply(env, { ...FORM, phone: '05011122' + String(40 + i) }, '9.9.9.9')).ok, true);
  const got = [...env.RATE.m.entries()].filter(([k]) => k.startsWith('hcand:9725011122') && k !== 'hcand:' + P1).map(([, v]) => JSON.parse(v));
  assert.equal(got.length, 9, 'all nine from one address are kept'); assert.equal(got.filter(r => r.flag === 'flood').length, 3); assert.equal(posts.length, 6);
  /* a doubtful submission never overwrites a record, and a clean one clears the mark */
  await apply(env, { ...FORM, name: 'זבל בדיקה', website: 'x' }, '2.2.2.2'); assert.equal(JSON.parse(env.RATE.m.get('hcand:' + P1)).name, 'דנה בדיקה');
  await apply(env, FORM, '3.3.3.3'); assert.equal('flag' in JSON.parse(env.RATE.m.get('hcand:' + P1)), false);
  /* only a real flood is dropped */
  env.RATE.m.set('hcandip:7.7.7.7:2026-12-27T11', '60'); await apply(env, { ...FORM, phone: '0509998877' }, '7.7.7.7'); assert.equal(env.RATE.m.has('hcand:972509998877'), false);
});
test('the workers area: worked events come from real shifts (past only); existing hostesses are listed; status, areas, rating', async () => {
  const P2 = '972502223344';
  const env = mkEnv({ hostshiftidx: JSON.stringify(['aaaaaaaa:' + P1, 'bbbbbbbb:' + P1, 'cccccccc:' + P1, 'aaaaaaaa:' + P2]),
    ['hostshift:aaaaaaaa:' + P1]: JSON.stringify({ date: '2026-12-10', name: 'חתונת בדיקה א' }), ['hostshift:bbbbbbbb:' + P1]: JSON.stringify({ date: '2026-12-20', name: 'חתונת בדיקה ב' }),
    ['hostshift:cccccccc:' + P1]: JSON.stringify({ date: '2027-01-05', name: 'חתונת בדיקה ג' }), ['hostshift:aaaaaaaa:' + P2]: JSON.stringify({ date: '2026-12-10', name: 'חתונת בדיקה א' }),
    ['staff:' + P2]: JSON.stringify({ name: 'מיכל בדיקה', role: 'hostess', g: 'f', sid: 'abc', at: '2026-11-01T00:00:00Z' }), 'staff:972503334455': JSON.stringify({ name: 'לא דיילת', role: 'owner' }) });
  await apply(env, FORM);
  let l = await cands(env, OWNER, { action: 'list' });
  assert.equal(l.rows.length, 2); const a = l.rows.find(r => r.phone === P1), m = l.rows.find(r => r.phone === P2);
  assert.deepEqual([a.events, a.coming, a.staff, a.form, a.status], [2, 1, false, true, 'new']); assert.equal(a.shifts[0].date, '2027-01-05');
  assert.deepEqual([m.name, m.events, m.staff, m.form, m.status], ['מיכל בדיקה', 1, true, false, 'active']);
  assert.deepEqual(l.counts, { new: 1, called: 0, talked: 0, fit: 0, active: 1, irrelevant: 0, fired: 0 });   /* 29/12 Richard: the applicant steps were added */ assert.deepEqual(Object.keys(l.statuses), STATUSES);
  assert.equal((await cands(env, OWNER, { action: 'set', phone: P1, status: 'boss' })).error, 'bad-status');
  assert.equal((await cands(env, OWNER, { action: 'set', phone: P1, status: 'fired', areas: ['צפון', 'x'], team_note: 'איחרה פעמיים' })).row.status, 'fired');
  assert.equal((await cands(env, OWNER, { action: 'rate', phone: P1, stars: 9 })).error, 'bad-stars');
  const r = await cands(env, OWNER, { action: 'rate', phone: P1, stars: 4, tok8: 'bbbbbbbb', event: 'חתונת בדיקה ב', date: '2026-12-20', note: 'הגיעה בזמן' });
  assert.equal(r.row.stars, 4); assert.equal(r.row.ratings[0].by, OWNER); assert.equal(r.row.ratings[0].tok8, 'bbbbbbbb'); assert.deepEqual(r.row.areas, ['צפון']);
  assert.equal((await cands(env, OWNER, { action: 'unrate', phone: P1, id: r.row.ratings[0].id })).row.ratings.length, 0);
  /* an existing hostess who never filled the form can be rated and changed too; she stays "not from the form" */
  const rm = await cands(env, OWNER, { action: 'rate', phone: P2, stars: 5, event: 'חתונת בדיקה א', date: '2026-12-10' });
  assert.deepEqual([rm.row.stars, rm.row.staff, rm.row.form, rm.row.status], [5, true, false, 'active']);
  l = await cands(env, OWNER, { action: 'list' }); assert.equal(l.rows.find(x => x.phone === P2).form, false); assert.equal(l.rows.length, 2);
  assert.equal((await cands(env, OWNER, { action: 'set', phone: '972500000000', status: 'active' })).error, 'not-found');
});
test('the change log entry: a real change is described in words; a list is not', () => {
  const e = CHANGE_ROUTES['/api/hostess-cands'];
  assert.equal(e.when({ action: 'list' }, { ok: true }), false); assert.equal(e.when({ action: 'set' }, { ok: false }), false); assert.equal(e.when({ action: 'set' }, { changed: true }), true);
  assert.match(e.summary({ action: 'set', status: 'fired' }, { row: { name: 'דנה בדיקה' } }), /דנה בדיקה · פוטרה/);
  assert.match(e.summary({ action: 'rate', stars: 4 }, { row: { name: 'דנה בדיקה' } }), /דירוג 4/);
});
test('who may open the workers area: a manager yes; a staff member no; no key = 403', async () => {
  const env = mkEnv(); await apply(env, FORM);
  assert.equal((await cands(env, STAFF, { action: 'list' })).error, 'admin-only');
  assert.equal((await cands(env, STAFF, { action: 'set', phone: P1, status: 'fired' })).error, 'admin-only');
  assert.equal(JSON.parse(env.RATE.m.get('hcand:' + P1)).status, 'new');
  assert.equal((await cands(env, OWNER, { action: 'list' }, 'wrong')).status, 403);
});
test('through the Worker: the public form needs no key; the workers area refuses without one', async () => {
  const env = mkEnv(); const ctx = { waitUntil: p => { if (p && p.catch) p.catch(() => {}); }, passThroughOnException: () => {} };
  const a = await worker.fetch(new Request('https://go.ishur.io/api/hostess-apply', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://ishur.io' }, body: JSON.stringify(FORM) }), env, ctx);
  assert.equal(a.status, 200); assert.deepEqual(await a.json(), { ok: true }); assert.equal(a.headers.get('access-control-allow-origin'), 'https://ishur.io');
  assert.ok(env.RATE.m.has('hcand:' + P1));
  const c = await worker.fetch(new Request('https://go.ishur.io/api/hostess-cands', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'list' }) }), env, ctx);
  assert.equal(c.status, 403);
});

test('27/12 the dates she cannot work: real Sunday-to-Thursday dates in the coming weeks are kept, and reach the workers area', async () => {
  assert.deepEqual(cleanOff(['2026-12-29', '2026-12-29', '2027-01-01', '2027-01-02', '2026-12-20', '2027-06-01', 'x', '2027-01-05'], '2026-12-27'), ['2026-12-29', '2027-01-05']);
  const env = mkEnv(); await apply(env, { ...FORM, off: ['2027-01-05', '2026-12-30', '2027-01-02'], note: 'אפשר רק אחרי 18:00?' });
  const r = JSON.parse(env.RATE.m.get('hcand:' + P1)); assert.deepEqual(r.off, ['2026-12-30', '2027-01-05']); assert.equal(r.note, 'אפשר רק אחרי 18:00?');
  const l = await cands(env, OWNER, { action: 'list' }); assert.deepEqual(l.rows[0].off, ['2026-12-30', '2027-01-05']); assert.equal(l.rows[0].note, 'אפשר רק אחרי 18:00?');
});

test('27/12 active = she is on the hostess list with her details and her dates, once, and nothing is sent to her', async () => {
  const env = mkEnv(); posts.length = 0;
  await apply(env, { ...FORM, off: ['2026-12-30', '2027-01-05'] });
  assert.equal(env.RATE.m.has('staff:' + P1), false, 'an applicant is not a hostess yet');
  const r = await cands(env, OWNER, { action: 'set', phone: P1, status: 'active' });
  const st = JSON.parse(env.RATE.m.get('staff:' + P1));
  assert.deepEqual([st.name, st.role, st.g, st.areas, st.car, st.exp, st.from], ['דנה בדיקה', 'hostess', 'f', ['מרכז', 'שפלה'], true, 'מלצרות', 'recruit']);
  assert.match(st.sid, /^[0-9a-f]{12}$/); assert.equal(env.RATE.m.get('staffsid:' + st.sid), P1); assert.equal(st.link_sent_at, undefined, 'no link was sent');
  assert.deepEqual(JSON.parse(env.RATE.m.get('hostunavail:' + P1)), ['2026-12-30', '2027-01-05']); assert.equal(r.row.staff, true);
  /* a second change keeps the same record and the same personal link; a new area reaches the hostess list */
  await cands(env, OWNER, { action: 'set', phone: P1, areas: ['צפון'] });
  const st2 = JSON.parse(env.RATE.m.get('staff:' + P1)); assert.equal(st2.sid, st.sid); assert.equal(st2.at, st.at); assert.deepEqual(st2.areas, ['צפון']);
  assert.equal([...env.RATE.m.keys()].filter(k => k.startsWith('staff:9725')).length, 1, 'one record, not two');
  assert.equal((await cands(env, OWNER, { action: 'list' })).rows.length, 1, 'one row in the recruiting area');
  /* a hostess who was already on the list keeps her name, link and dates; only details are added */
  const P2 = '972502223344'; env.RATE.m.set('staff:' + P2, JSON.stringify({ name: 'מיכל בדיקה', role: 'hostess', g: 'f', sid: 'aaaaaaaaaaaa', at: '2026-11-01T00:00:00Z', link_sent_at: '2026-12-01T00:00:00Z' })); env.RATE.m.set('hostunavail:' + P2, JSON.stringify(['2027-01-10']));
  await apply(env, { ...FORM, name: 'מיכל ב', phone: '0502223344', off: ['2027-01-12'] }, '4.4.4.4'); await cands(env, OWNER, { action: 'set', phone: P2, status: 'active' });
  const m = JSON.parse(env.RATE.m.get('staff:' + P2)); assert.deepEqual([m.name, m.sid, m.link_sent_at, m.from], ['מיכל בדיקה', 'aaaaaaaaaaaa', '2026-12-01T00:00:00Z', '']); assert.deepEqual(JSON.parse(env.RATE.m.get('hostunavail:' + P2)), ['2027-01-10', '2027-01-12']);
  /* a number of the team is never turned into a hostess */
  env.RATE.m.set('staff:972503334455', JSON.stringify({ name: 'בעלים', role: 'owner' })); assert.equal((await enroll(env, { phone: '972503334455', name: 'x' }, Date.now())).role, 'owner');
  /* not relevant / let go does not write a hostess record */
  await apply(env, { ...FORM, phone: '0506667788' }, '5.5.5.5'); await cands(env, OWNER, { action: 'set', phone: '972506667788', status: 'irrelevant' }); assert.equal(env.RATE.m.has('staff:972506667788'), false);
});
test('27/12 the event she still has to be rated for: a past shift with no rating, until it is rated', async () => {
  const env = mkEnv({ hostshiftidx: JSON.stringify(['aaaaaaaa:' + P1, 'cccccccc:' + P1]), ['hostshift:aaaaaaaa:' + P1]: JSON.stringify({ date: '2026-12-10', name: 'חתונת בדיקה א' }), ['hostshift:cccccccc:' + P1]: JSON.stringify({ date: '2027-01-05', name: 'חתונת בדיקה ג' }) });
  await apply(env, FORM);
  let row = (await cands(env, OWNER, { action: 'list' })).rows[0]; assert.deepEqual(row.to_rate.map(x => x.tok8), ['aaaaaaaa'], 'only the past one');
  row = (await cands(env, OWNER, { action: 'rate', phone: P1, stars: 5, tok8: 'aaaaaaaa', event: 'חתונת בדיקה א', date: '2026-12-10' })).row; assert.deepEqual(row.to_rate, []); assert.equal(row.stars, 5);
});

test('29/12 a call mark: the first one moves a new applicant to called, a later status stays, and the count shows', async () => {
  const env = mkEnv(); await apply(env, FORM);
  const a = await cands(env, OWNER, { action: 'touch', phone: P1 });
  assert.deepEqual([a.row.status, a.row.calls, !!a.row.last_call], ['called', 1, true]);
  await cands(env, OWNER, { action: 'set', phone: P1, status: 'fit' });
  const b2 = await cands(env, OWNER, { action: 'touch', phone: P1 });
  assert.deepEqual([b2.row.status, b2.row.calls], ['fit', 2]);
  const c = await cands(env, OWNER, { action: 'untouch', phone: P1 }); assert.equal(c.row.calls, 1);
  for (const s of ['called', 'talked', 'fit']) assert.equal((await cands(env, OWNER, { action: 'set', phone: P1, status: s })).row.status, s);
  assert.equal(JSON.parse(await env.RATE.get('staff:' + P1)), null, 'not on the hostess list before she is recruited');
});

test('29/12 the weekly availability link: only a hostess on the list is recorded; unmarked days go to her days off, marked ones come off; the team sees it', async () => {
  const env = mkEnv(); let dirty = 0;
  const week = async (body, ip = '7.7.7.7') => (await handleWeek(new Request('https://x/api/hostess-week', { method: 'POST', headers: { 'cf-connecting-ip': ip }, body: JSON.stringify(body) }), env, '', { okJson, deny, now: () => Date.parse('2026-12-27T12:00:00Z'), dirty: async () => { dirty++; } })).json();
  const DAYS7 = ['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'];
  assert.deepEqual(await week({ phone: '03-5551234', days: DAYS7, can: [] }), { ok: false, field: 'phone' });
  assert.deepEqual(await week({ phone: P1, days: DAYS7, can: DAYS7 }), { ok: true }, 'not on the hostess list: nothing is written, and the answer is the same plain ok as for everybody (29/12: no hint whether the number is known)');
  assert.equal(await env.RATE.get('hostunavail:' + P1), null); assert.equal(await env.RATE.get('hostweek:' + P1), null);
  await apply(env, FORM); await cands(env, OWNER, { action: 'set', phone: P1, status: 'active' });
  await env.RATE.put('hostunavail:' + P1, JSON.stringify(['2026-12-28', '2027-02-10']));
  assert.deepEqual(await week({ phone: '050-1112233', week: '2026-12-27', days: [...DAYS7, '2026-12-01', '2027-03-01', 'x'], can: ['2026-12-28', '2026-12-31', '2027-03-01'] }), { ok: true });
  assert.deepEqual(JSON.parse(await env.RATE.get('hostunavail:' + P1)), ['2026-12-27', '2026-12-29', '2026-12-30', '2027-01-01', '2027-01-02', '2027-02-10'], 'the marked days came off, the rest of the week went on, a far date is kept');
  const w = JSON.parse(await env.RATE.get('hostweek:' + P1)); assert.deepEqual([w.week, w.can, w.off.length], ['2026-12-27', ['2026-12-28', '2026-12-31'], 5]);
  assert.equal(dirty, 1);
  const row = (await cands(env, OWNER, { action: 'list' })).rows.find(r => r.phone === P1);
  assert.deepEqual(row.week.can, ['2026-12-28', '2026-12-31']); assert.ok(row.week.at);
  await week({ phone: P1, days: DAYS7, can: DAYS7 });
  assert.deepEqual(JSON.parse(await env.RATE.get('hostunavail:' + P1)), ['2027-02-10'], 'filled again: free all week');
  assert.equal(posts.filter(t => /זמינות/.test(t)).length, 0, 'nothing is sent to anybody');
});

/* 29/12 one recruiting process for a hostess, a phone agent, or both */
test('roles: the form keeps what she applied for; no roles = hostess', () => {
  assert.deepEqual(parseApply({ ...FORM }).roles, ['hostess']);
  assert.deepEqual(parseApply({ ...FORM, roles: ['rep'] }).roles, ['rep']);
  assert.deepEqual(parseApply({ ...FORM, roles: ['rep', 'hostess', 'boss'] }).roles, ['hostess', 'rep']);
  assert.deepEqual(parseApply({ ...FORM, roles: 'rep' }).roles, ['hostess']);
});
test('roles: "גויסה" enrolls an agent as a caller with no email, a hostess as staff, both as both; nothing is sent', async () => {
  const env = mkEnv(), P2 = '972500000031', P3 = '972500000032';
  await apply(env, { ...FORM, roles: ['rep'] });
  await apply(env, { ...FORM, name: 'מאיה בדיקה', phone: P2, roles: ['hostess', 'rep'] }, '2.2.2.2');
  await apply(env, { ...FORM, name: 'נועה בדיקה', phone: P3 }, '3.3.3.3');
  assert.equal(await env.RATE.get('caller:' + P1), null, 'an applicant is not a caller yet');
  let r = await cands(env, OWNER, { action: 'set', phone: P1, status: 'active' });
  assert.deepEqual([r.ok, r.row.roles, r.row.caller, r.row.staff], [true, ['rep'], true, false]);
  const c = JSON.parse(await env.RATE.get('caller:' + P1));
  assert.deepEqual([c.name, c.email, c.active, c.from], ['דנה בדיקה', '', true, 'recruit']);
  assert.equal(await env.RATE.get('staff:' + P1), null, 'an agent only: never on the hostess list');
  r = await cands(env, OWNER, { action: 'set', phone: P2, status: 'active' });
  assert.deepEqual([r.row.roles, r.row.caller, r.row.staff], [['hostess', 'rep'], true, true]);
  assert.equal(JSON.parse(await env.RATE.get('staff:' + P2)).role, 'hostess'); assert.ok(await env.RATE.get('caller:' + P2));
  r = await cands(env, OWNER, { action: 'set', phone: P3, status: 'active' });
  assert.deepEqual([r.row.roles, r.row.caller, r.row.staff], [['hostess'], false, true]);
  assert.equal(await env.RATE.get('caller:' + P3), null, 'a hostess only: never a caller');
  /* the owner sets her email in the call-centre screen, later removes her: a note on her card changes neither */
  await env.RATE.put('caller:' + P1, JSON.stringify({ ...c, email: 'dana@example.test' }));
  await cands(env, OWNER, { action: 'set', phone: P1, team_note: 'מתחילה ביום ראשון' });
  assert.equal(JSON.parse(await env.RATE.get('caller:' + P1)).email, 'dana@example.test', 'an existing caller is never overwritten');
  await env.RATE.delete('caller:' + P1);
  await cands(env, OWNER, { action: 'set', phone: P1, team_note: 'עזבה' });
  assert.equal(await env.RATE.get('caller:' + P1), null, 'a removed caller does not come back with a note');
  /* giving an active hostess the agent role enrolls her then */
  r = await cands(env, OWNER, { action: 'set', phone: P3, roles: ['hostess', 'rep'] });
  assert.ok(await env.RATE.get('caller:' + P3)); assert.deepEqual(r.row.roles, ['hostess', 'rep']);
  const list = await cands(env, OWNER, { action: 'list' });
  assert.deepEqual(list.jobs, { hostess: 'דיילת', rep: 'מוקדנית' }); assert.equal(list.rows.length, 3);
});
test('roles: an agent added in the call-centre screen is listed as recruited; an inactive one is not', async () => {
  const env = mkEnv({ 'caller:972500000041': JSON.stringify({ name: 'שני בדיקה', email: '', active: true }), 'caller:972500000042': JSON.stringify({ name: 'לא פעילה', active: false }) });
  const list = await cands(env, OWNER, { action: 'list' });
  assert.deepEqual(list.rows.map(x => [x.name, x.status, x.roles, x.staff]), [['שני בדיקה', 'active', ['rep'], false]]);
});

/* 29/12 the weekly link by phone for everyone: who am I, and an agent's three shifts per day */
test('weekly link: the lookup says her first name and roles; an agent taps shifts and the planner reads them; an unknown number learns nothing', async () => {
  const { saveRepWeek, repWeekGrid, planRepWeek, normShifts, openShifts, covers, normAvail } = await import('../crew.js');
  const REP = '972500000051', BOTH = '972500000052', NOW = Date.parse('2026-12-27T12:00:00Z');   /* a Sunday */
  const env = mkEnv({ ['caller:' + REP]: JSON.stringify({ name: 'דנה בדיקה', email: '', active: true }), ['caller:' + BOTH]: JSON.stringify({ name: 'מאיה בדיקה', active: true }), ['staff:' + BOTH]: JSON.stringify({ name: 'מאיה בדיקה', role: 'hostess', sid: 'c'.repeat(24) }),
    'caller:972500000053': JSON.stringify({ name: 'לא פעילה', active: false }) });
  const week = async (body, ip = '8.8.8.8') => (await handleWeek(new Request('https://x/api/hostess-week', { method: 'POST', headers: { 'cf-connecting-ip': ip }, body: JSON.stringify(body) }), env, '', { okJson, deny, now: () => NOW, repWeek: saveRepWeek, repGrid: repWeekGrid })).json();
  const DAYS7 = ['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'];
  assert.deepEqual(await week({ phone: '050-0000099', lookup: true, days: DAYS7 }), { ok: true }, 'unknown: no name, no roles');
  assert.deepEqual(await week({ phone: '972500000053', lookup: true, days: DAYS7 }), { ok: true }, 'an inactive agent is nobody');
  let r = await week({ phone: REP, lookup: true, days: DAYS7 });
  assert.deepEqual(r.me, { name: 'דנה', roles: ['rep'] });
  assert.deepEqual(r.rep.slots.map(x => [x.id, x.he, x.from, x.to]), [['m', 'בוקר', '09:00', '13:00'], ['n', 'צהריים', '13:00', '17:00'], ['e', 'ערב', '17:00', '21:00']]);
  assert.deepEqual(r.rep.days.find(x => x.date === '2027-01-01').open, ['m'], 'Friday: only the shift that ends by 13:00');
  assert.deepEqual(r.rep.days.find(x => x.date === '2027-01-02').open, [], 'Saturday: the phones are closed');
  assert.equal(await env.RATE.get('crewavail:r' + REP), null, 'a lookup writes nothing');
  assert.deepEqual((await week({ phone: BOTH, lookup: true, days: DAYS7 })).me, { name: 'מאיה', roles: ['hostess', 'rep'] });
  assert.deepEqual(await week({ phone: REP, week: '2026-12-27', rep: { '2026-12-28': ['m', 'n'], '2026-12-29': ['e', 'x'], '2026-12-30': [], '2027-01-01': ['m', 'e'], '2027-01-02': ['m'], '2027-03-01': ['m'] } }), { ok: true });
  const av = JSON.parse(await env.RATE.get('crewavail:r' + REP));
  assert.deepEqual(av.ex, { '2026-12-28': [{ from: '09:00', to: '17:00' }], '2026-12-29': [{ from: '17:00', to: '21:00' }], '2026-12-30': 'off', '2027-01-01': [{ from: '09:00', to: '13:00' }] }, 'tapped shifts become her hours, none = off, a closed day and a far date are not written');
  assert.ok(covers(normAvail(av), '2026-12-28', '13:00', '17:00') && !covers(normAvail(av), '2026-12-28', '17:00', '21:00') && !covers(normAvail(av), '2026-12-30', '09:00', '13:00'));
  const rw = JSON.parse(await env.RATE.get('repweek:' + REP)); assert.deepEqual([rw.week, rw.can['2026-12-28'], rw.can['2026-12-30']], ['2026-12-27', ['m', 'n'], []]);
  assert.equal(await env.RATE.get('staff:' + REP), null); assert.equal(await env.RATE.get('hostweek:' + REP), null, 'an agent only: no hostess record');
  /* both roles: one request, both parts */
  await week({ phone: BOTH, week: '2026-12-27', days: DAYS7, can: ['2026-12-31'], rep: { '2026-12-28': ['e'] } });
  assert.deepEqual(JSON.parse(await env.RATE.get('hostweek:' + BOTH)).can, ['2026-12-31']);
  assert.deepEqual(JSON.parse(await env.RATE.get('crewavail:r' + BOTH)).ex, { '2026-12-28': [{ from: '17:00', to: '21:00' }] });
  /* the owner's hours, and the pure plan */
  const sh = normShifts({ m: { from: '08:00', to: '12:00' }, n: { from: '15:00', to: '14:00' } });
  assert.deepEqual([sh.m, sh.n, sh.e], [{ from: '08:00', to: '12:00' }, { from: '13:00', to: '17:00' }, { from: '17:00', to: '21:00' }]);
  assert.deepEqual(openShifts('2026-12-28', sh, () => true), [], 'a holiday: closed');
  assert.deepEqual(planRepWeek(null, { '2026-12-26': ['m'], '2026-12-28': ['m'] }, { today: '2026-12-27', shifts: sh, isHoliday: () => false }).can, { '2026-12-28': ['m'] }, 'a past date is not taken');
  /* the address limit counts both requests */
  for (let i = 0; i < 80; i++) await week({ phone: REP, lookup: true, days: DAYS7 }, '9.9.9.9');
  assert.deepEqual(await week({ phone: REP, lookup: true, days: DAYS7 }, '9.9.9.9'), { ok: true }, 'past the limit: a plain ok, nothing more');
});

test('29/12 "ביטול" after "סימון כגויסה": the fresh records recruiting made go; an older one, one from another screen, and a plain move back stay', async () => {
  const P2 = '972500000031', P3 = '972500000032', P4 = '972500000033';
  const old = new Date(dC.now() - 3600e3).toISOString();
  const env = mkEnv({ ['caller:' + P4]: JSON.stringify({ name: 'שני בדיקה', email: '', active: true, at: old, from: 'recruit' }) });
  await apply(env, { ...FORM, name: 'מאיה בדיקה', phone: P2, roles: ['hostess', 'rep'] }, '2.2.2.2');
  await apply(env, { ...FORM, name: 'נועה בדיקה', phone: P3 }, '3.3.3.3');
  await apply(env, { ...FORM, name: 'שני בדיקה', phone: P4, roles: ['rep'] }, '4.4.4.4');
  /* both roles, then the undo: off both lists, back to her stage */
  await cands(env, OWNER, { action: 'set', phone: P2, status: 'active' });
  const sid = JSON.parse(await env.RATE.get('staff:' + P2)).sid; assert.ok(await env.RATE.get('caller:' + P2));
  let r = await cands(env, OWNER, { action: 'set', phone: P2, status: 'new', undo: true });
  assert.deepEqual([r.ok, r.row.status, r.row.staff, r.row.caller], [true, 'new', false, false]);
  assert.deepEqual([await env.RATE.get('staff:' + P2), await env.RATE.get('staffsid:' + sid), await env.RATE.get('caller:' + P2)], [null, null, null]);
  /* a plain move back to candidates removes nobody */
  await cands(env, OWNER, { action: 'set', phone: P3, status: 'active' });
  r = await cands(env, OWNER, { action: 'set', phone: P3, status: 'fit' });
  assert.ok(await env.RATE.get('staff:' + P3), 'no undo flag: she stays on the list');
  /* a caller record older than the window is not hers to take back */
  await cands(env, OWNER, { action: 'set', phone: P4, status: 'active' });
  await cands(env, OWNER, { action: 'set', phone: P4, status: 'new', undo: true });
  assert.ok(await env.RATE.get('caller:' + P4), 'an older record stays');
  /* a hostess the team added in another screen (no recruit mark) stays */
  await env.RATE.put('staff:' + P1, JSON.stringify({ name: 'דנה בדיקה', role: 'hostess', sid: 'abc', at: new Date(dC.now()).toISOString() }));
  await apply(env, FORM); await cands(env, OWNER, { action: 'set', phone: P1, status: 'active' });
  await cands(env, OWNER, { action: 'set', phone: P1, status: 'new', undo: true });
  assert.ok(await env.RATE.get('staff:' + P1), 'a record recruiting did not make stays');
  /* undo with a status that is still active does nothing */
  await cands(env, OWNER, { action: 'set', phone: P3, status: 'active' });
  await cands(env, OWNER, { action: 'set', phone: P3, status: 'active', undo: true });
  assert.ok(await env.RATE.get('staff:' + P3));
});

test('29/12 night, availability by role: a hostess keeps her dates; an agent stores shifts per weekday; both store the part of each date; recruiting copies the agent part to her weekly pattern', async () => {
  const { saveRepDefaults, formShifts, repDefaults, DEFAULT_SHIFTS } = await import('../crew.js');
  assert.deepEqual(cleanRepDays({ 0: ['m', 'x', 'e'], 2: ['n'], 5: ['m', 'e'], 6: ['m'], 9: ['m'] }), { 0: ['m', 'e'], 2: ['n'], 5: ['m'] }, 'Friday: the morning only; no Saturday');
  assert.deepEqual(cleanOffParts({ '2026-12-29': 'm', '2026-12-30': 'zzz', '2027-01-02': 'all', '2026-12-31': 'all', '2020-01-01': 'e' }, '2026-12-27'), { '2026-12-29': 'm', '2026-12-31': 'all' }, 'real coming weekdays, known parts');
  const P2 = '972500000031', P3 = '972500000032', env = mkEnv();
  const dA2 = { ...dA, repShifts: formShifts }, dC2 = { ...dC, repDefaults: saveRepDefaults };
  const ap = async (body, ip) => (await handleApply(new Request('https://x/api/hostess-apply', { method: 'POST', headers: { 'cf-connecting-ip': ip }, body: JSON.stringify(body) }), env, '', dA2)).json();
  const cd = async body => (await handleCands(new Request('https://x/api/hostess-cands', { method: 'POST', headers: { 'x-ishur-user': OWNER }, body: JSON.stringify({ admin_key: 'k', ...body }) }), env, '', dC2)).json();
  /* the form asks for the hours once; nothing is stored */
  const sh = await ap({ ask: 'shifts' }, '9.9.9.1'); assert.deepEqual(sh.shifts.map(s => [s.id, s.he, s.from, s.to]), [['m', 'בוקר', '09:00', '13:00'], ['n', 'צהריים', '13:00', '17:00'], ['e', 'ערב', '17:00', '21:00']]);
  assert.equal([...env.RATE.m.keys()].filter(k => k.startsWith('hcand')).length, 0);
  /* a hostess only: as before */
  await ap({ ...FORM, off: ['2026-12-29'], rep_days: { 0: ['m'] }, off_parts: { '2026-12-30': 'm' } }, '9.9.9.2');
  let rec = JSON.parse(await env.RATE.get('hcand:' + P1)); assert.deepEqual([rec.off, rec.rep_days, rec.off_parts], [['2026-12-29'], undefined, undefined]);
  /* an agent only: shifts per weekday, no event dates */
  await ap({ ...FORM, name: 'מאיה בדיקה', phone: P2, roles: ['rep'], off: ['2026-12-29'], rep_days: { 0: ['m', 'n', 'e'], 1: ['m'], 5: ['m'] } }, '9.9.9.3');
  rec = JSON.parse(await env.RATE.get('hcand:' + P2)); assert.deepEqual([rec.rep_days, rec.off, rec.off_parts], [{ 0: ['m', 'n', 'e'], 1: ['m'], 5: ['m'] }, [], undefined]);
  /* both: the part of each date; "not in the morning" is not an evening she cannot */
  await ap({ ...FORM, name: 'נועה בדיקה', phone: P3, roles: ['hostess', 'rep'], rep_days: { 2: ['m', 'n'], 3: ['m', 'n', 'e'] }, off_parts: { '2026-12-29': 'm', '2026-12-30': 'e', '2026-12-31': 'all' } }, '9.9.9.4');
  rec = JSON.parse(await env.RATE.get('hcand:' + P3)); assert.deepEqual([rec.off_parts, rec.off], [{ '2026-12-29': 'm', '2026-12-30': 'e', '2026-12-31': 'all' }, ['2026-12-30', '2026-12-31']]);
  let r = await cd({ action: 'list' }); const row = r.rows.find(x => x.phone === P3); assert.deepEqual([row.rep_days, row.off_parts['2026-12-29']], [{ 2: ['m', 'n'], 3: ['m', 'n', 'e'] }, 'm']);
  /* recruited: the weekly pattern the planner reads */
  await cd({ action: 'set', phone: P3, status: 'active' });
  const av = JSON.parse(await env.RATE.get('crewavail:r' + P3));
  assert.deepEqual(av.weekly, { 0: 'off', 1: 'off', 2: [{ from: '09:00', to: '17:00' }], 3: [{ from: '09:00', to: '21:00' }], 4: 'off', 5: 'off', 6: 'off' });
  assert.deepEqual(av.ex, { '2026-12-29': [{ from: '13:00', to: '17:00' }], '2026-12-30': [{ from: '09:00', to: '17:00' }], '2026-12-31': 'off' }, 'Tue 29/12 without the morning, Wed 30/12 without the evening, Thu 31/12 off');
  /* a pattern that exists is never replaced */
  await env.RATE.put('crewavail:r' + P2, JSON.stringify({ weekly: { 0: 'off' }, ex: {} }));
  await cd({ action: 'set', phone: P2, status: 'active' }); assert.deepEqual(JSON.parse(await env.RATE.get('crewavail:r' + P2)).weekly, { 0: 'off' });
  /* a hostess only: no agent record at all */
  await cd({ action: 'set', phone: P1, status: 'active' }); assert.equal(await env.RATE.get('crewavail:r' + P1), null);
  assert.deepEqual(repDefaults({ 0: ['e'] }, {}, { today: '2026-12-27', shifts: DEFAULT_SHIFTS }).weekly[0], [{ from: '17:00', to: '21:00' }]);
  /* she applies again for another role: the old role's answers do not stay */
  const P4 = '972500000034', both = { ...FORM, name: 'טל בדיקה', phone: P4, roles: ['hostess', 'rep'], rep_days: { 0: ['m'] }, off_parts: { '2026-12-29': 'm', '2026-12-30': 'all' } };
  await ap(both, '9.9.9.5'); await ap({ ...FORM, name: 'טל בדיקה', phone: P4, roles: ['hostess'], off: ['2026-12-31'] }, '9.9.9.5');
  rec = JSON.parse(await env.RATE.get('hcand:' + P4)); assert.deepEqual([rec.rep_days, rec.off_parts, rec.off], [undefined, undefined, ['2026-12-31']], 'both → hostess');
  await ap(both, '9.9.9.5'); await ap({ ...FORM, name: 'טל בדיקה', phone: P4, roles: ['rep'], rep_days: { 1: ['n'] } }, '9.9.9.5');
  rec = JSON.parse(await env.RATE.get('hcand:' + P4)); assert.deepEqual([rec.rep_days, rec.off_parts, rec.off], [{ 1: ['n'] }, undefined, []], 'both → agent');
  /* "ביטול" right after the hire takes the weekly pattern back too, so a later hire starts from her newest answer */
  await cd({ action: 'set', phone: P4, status: 'active' }); assert.ok(await env.RATE.get('crewavail:r' + P4));
  await cd({ action: 'set', phone: P4, status: 'new', undo: true }); assert.deepEqual([await env.RATE.get('caller:' + P4), await env.RATE.get('crewavail:r' + P4)], [null, null]);
});
