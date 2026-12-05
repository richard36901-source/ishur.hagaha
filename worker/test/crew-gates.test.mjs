// node --test worker/test/crew-gates.test.mjs — 05/12/2026 (Richard): the older staff routes ask who is signed in
// (pay = the owner, and the manager only while his switch is on), and each worker's agreement is an owner-only file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { accessOf, crewDocRoute, shabbatClash } from '../crew.js';
import { handleHostessPay } from '../hostess-pay.js';
import { handleCallers } from '../callers.js';
import { okJson, deny, isAdmin, kvPrefix } from '../lib.js';

const J = JSON.stringify, OWNER = 'richardtomskiy@gmail.com', MANAGER = 'shalevdrix3@gmail.com', DANA = '972501111111', MAYA = '972502222222', HILA = '972503333333';
function world(extra = {}) {
  const m = new Map(Object.entries({ ['caller:' + DANA]: J({ name: 'דנה', email: 'dana@x.co', active: true }), ['caller:' + MAYA]: J({ name: 'מאיה', email: 'maya@x.co', active: true }),
    ['staff:' + HILA]: J({ name: 'הילה' }), ['hostpay:' + HILA]: J({ mode: 'hour', rate: 60 }), ...extra })), meta = new Map();
  return { m, meta, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v, o) => { m.set(k, v); if (o && o.metadata) meta.set(k, o.metadata); }, delete: async k => { m.delete(k); meta.delete(k); },
    getWithMetadata: async k => (m.has(k) ? { value: m.get(k), metadata: meta.get(k) || null } : { value: null, metadata: null }),
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name, metadata: meta.get(name) || null })), list_complete: true }) };
}
const req = (path, who, body, headers = {}) => new Request('https://x' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(who ? { 'x-ishur-user': who } : {}), ...headers }, body: J({ admin_key: 'k', ...body }) });
const normPhone = v => String(v || '').replace(/\D/g, '');
const pay = (st, who, body = {}) => handleHostessPay(req('/api/hostess-pay', who, body), { RATE: st, ADMIN_KEY: 'k' }, '', { okJson, deny, isAdmin, kvPrefix, access: accessOf });
const callers = (st, who, body = {}) => handleCallers(req('/api/callers', who, body), { RATE: st, ADMIN_KEY: 'k' }, '', { okJson, deny, isAdmin, normPhone, kvPrefix, access: accessOf });

test('pay route: the owner and the bare key pass; the manager only while the switch is on; a rep and a stranger never', async () => {
  const st = world();
  assert.equal((await pay(st, OWNER)).status, 200);
  assert.equal((await pay(st, '')).status, 200, 'a script with the admin key is the owner');
  assert.equal((await pay(st, MANAGER)).status, 403, 'switch off');
  assert.equal((await pay(st, 'dana@x.co')).status, 403);
  assert.equal((await pay(st, 'someone@x.co')).status, 403);
  st.m.set('crewcfg', J({ manager_sees_pay: true }));
  assert.equal((await pay(st, MANAGER)).status, 200, 'switch on');
  assert.equal((await pay(st, 'dana@x.co')).status, 403);
});
test('pay route: a rate is set by the owner only, also while the manager sees pay', async () => {
  const st = world({ crewcfg: J({ manager_sees_pay: true }) });
  assert.equal((await pay(st, MANAGER, { set_rate: { phone: HILA, mode: 'hour', rate: 999 } })).status, 403);
  assert.equal(JSON.parse(st.m.get('hostpay:' + HILA)).rate, 60, 'untouched');
  assert.equal((await pay(st, OWNER, { set_rate: { phone: HILA, mode: 'hour', rate: 70 } })).status, 200);
  assert.equal(JSON.parse(st.m.get('hostpay:' + HILA)).rate, 70);
});
test('callers route: leads see everybody; a rep sees and clocks only herself; a stranger is refused', async () => {
  const st = world();
  let r = await callers(st, OWNER); assert.equal(r.status, 200); assert.equal((await r.json()).callers.length, 2);
  r = await callers(st, MANAGER); assert.equal((await r.json()).callers.length, 2);
  assert.equal((await callers(st, 'someone@x.co')).status, 403);
  r = await callers(st, 'dana@x.co', { clock: { phone: MAYA, on: true } }); const j = await r.json();
  assert.equal(r.status, 200); assert.deepEqual(j.callers.map(c => c.phone), [DANA]);
  assert.equal(st.m.has('callshift:' + MAYA), false, "she cannot clock Maya in"); assert.equal(st.m.has('callshift:' + DANA), true, 'her own clock started');
});
test('agreement: owner uploads, reads the same bytes back and deletes; nobody else gets in', async () => {
  const st = world(), env = { RATE: st, ADMIN_KEY: 'k' }, bytes = new Uint8Array([37, 80, 68, 70, 1, 2, 3, 250]);
  const up = (who, pid = 'r' + DANA, type = 'application/pdf', key = 'k') => { const fd = new FormData(); fd.append('pid', pid); fd.append('file', new File([bytes], 'הסכם דנה.pdf', { type }));
    return crewDocRoute(new Request('https://x/api/crew-doc', { method: 'POST', headers: { 'x-admin-key': key, ...(who ? { 'x-ishur-user': who } : {}) }, body: fd }), env, ''); };
  for (const who of [MANAGER, 'dana@x.co', 'someone@x.co']) assert.equal((await up(who)).status, 403, who);
  assert.equal((await up(OWNER, 'r' + DANA, 'application/pdf', 'wrong')).status, 403, 'no key, no entry');
  assert.equal(st.m.has('crewdoc:r' + DANA), false);
  assert.equal((await (await up(OWNER, 'r' + DANA, 'text/html')).json()).error, 'bad-type');
  assert.equal((await (await up(OWNER, 'r972509999999')).json()).error, 'unknown-person');
  const ok = await (await up(OWNER)).json(); assert.equal(ok.ok, true); assert.equal(ok.doc.name, 'הסכם דנה.pdf');
  for (const who of [MANAGER, 'dana@x.co']) assert.equal((await crewDocRoute(req('/api/crew-doc', who, { get: 'r' + DANA }), env, '')).status, 403);
  const got = await crewDocRoute(req('/api/crew-doc', OWNER, { get: 'r' + DANA }), env, '');
  assert.equal(got.headers.get('Content-Type'), 'application/pdf'); assert.deepEqual(new Uint8Array(await got.arrayBuffer()), bytes);
  assert.equal((await crewDocRoute(req('/api/crew-doc', MANAGER, { del: 'r' + DANA }), env, '')).status, 403); assert.equal(st.m.has('crewdoc:r' + DANA), true);
  assert.equal((await (await crewDocRoute(req('/api/crew-doc', OWNER, { del: 'r' + DANA }), env, '')).json()).ok, true); assert.equal(st.m.has('crewdoc:r' + DANA), false);
});
test('a rep shift: Friday after 13:00 and all of Saturday, evening included, are closed; Sunday is open', () => {
  assert.equal(shabbatClash('2026-12-11', '13:00'), false); assert.equal(shabbatClash('2026-12-11', '13:30'), true);
  assert.equal(shabbatClash('2026-12-12', '21:30'), true, 'Motzei Shabbat'); assert.equal(shabbatClash('2026-12-13', '20:30'), false);
});

/* 05/12 the Sunday-event reminder (ishur_rishon_*): the guard's reworded copies read as Hebrew at every level and keep every variable */
import { reword, placeholders } from '../templateguard.js';
test('template guard: a Sunday reminder is reworded like the day-before one', () => {
  const body = 'היי {{1}}, תזכורת קטנה: ביום ראשון חוגגים את {{2}}! 🎉\n📅 בתאריך {{3}} בשעה {{4}}\n📍 הכתובת: {{5}}\nשמרו את ההודעה עם הפרטים, ונתראה שם. מחכים לראותכם!';
  assert.equal(reword(body, 2).split('\n')[0], 'היי {{1}}, עדכון לקראת האירוע ביום ראשון, {{2}}.');
  for (const lv of [1, 2, 3]) assert.equal(placeholders(reword(body, lv)).join(), placeholders(body).join());
  assert.ok(!/מתקיים את/.test(reword(body, 2)));
});

/* the same gates through the worker's own fetch: a Google session keeps its identity all the way in, and the batch
   route (/api/admin/home rebuilds requests with the key alone, which would read as the owner) cannot reach these routes */
test('wiring: a signed-in rep or stranger is refused on the older routes through the worker; the batch route does not carry them', async () => {
  const { default: worker } = await import('../index.js'); const { createSession } = await import('../auth.js');
  const U = (email, name, role, pages) => ['user:' + email, J({ email, name, role, pages, layers: [], active: true })];
  const env = { ADMIN_KEY: 'k', RATE: world(Object.fromEntries([U(OWNER, 'ריצארד', 'owner', 'all'), U(MANAGER, 'שלו', 'staff', 'all'), U('dana@x.co', 'דנה', 'staff', ['sales']), U('noa@x.co', 'נועה', 'staff', ['journal'])])) }, ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
  const post = async (path, body) => { const r = await worker.fetch(new Request('https://go.ishur.io' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://ishur.io' }, body: J(body) }), env, ctx);
    let j = {}; try { j = await r.json(); } catch {} return { status: r.status, j }; };
  const rep = await createSession(env, 'dana@x.co'), stranger = await createSession(env, 'noa@x.co'), mgr = await createSession(env, MANAGER), own = await createSession(env, OWNER);
  for (const path of ['/api/hostess-pay', '/api/journal-hostess', '/api/crew-doc']) for (const s of [rep, stranger]) { const r = await post(path, { session: s, get: 'r' + DANA }); assert.equal(r.status, 403, path); assert.ok(['not-allowed', 'no-access'].includes(r.j.error), path + ' refused by the role gate, not by the key: ' + r.j.error); }
  { const r = await post('/api/callers', { session: stranger }); assert.equal(r.status, 403); assert.equal(r.j.error, 'not-allowed'); }
  const mine = await post('/api/callers', { session: rep }); assert.equal(mine.status, 200, J(mine.j)); assert.deepEqual(mine.j.callers.map(c => c.phone), [DANA], 'her own row only');
  assert.equal((await post('/api/hostess-pay', { session: mgr })).status, 403, 'the manager, switch off');
  assert.equal((await post('/api/crew-doc', { session: mgr, get: 'r' + DANA })).status, 403, 'an agreement is never the manager\'s');
  assert.equal((await post('/api/journal-hostess', { session: mgr })).status, 200);
  assert.equal((await post('/api/hostess-pay', { session: own })).status, 200);
  assert.equal((await post('/api/callers', { session: own })).j.callers.length, 2);
  const batch = await post('/api/admin/home', { session: rep, calls: ['/api/callers', '/api/hostess-pay', '/api/journal-hostess', '/api/crew', '/api/crew-doc'].map(p => ({ p, m: 'POST', b: {} })) });
  assert.equal(batch.status, 200); for (const r of batch.j.results) assert.equal(r.s, 400, 'not a batchable read');
});

test('a rep cannot start a shift from Friday 13:00 until Sunday; she can always end one', async () => {
  const { crewRoute, ilEpoch } = await import('../crew.js');
  const st = world(), at = (date, hm, on) => crewRoute(req('/api/crew', 'dana@x.co', { action: 'clock', on }), { RATE: st, ADMIN_KEY: 'k' }, '', { now: ilEpoch(date, hm) }).then(r => r.json());
  assert.equal((await at('2027-01-15', '12:30', true)).ok, true, 'Friday morning'); assert.equal((await at('2027-01-15', '13:40', false)).ok, true, 'ending after 13:00 is fine');
  assert.equal((await at('2027-01-15', '13:00', true)).error, 'closed'); assert.equal((await at('2027-01-16', '21:30', true)).error, 'closed', 'Motzei Shabbat');
  assert.equal(st.m.has('callshift:' + DANA), false); assert.equal((await at('2027-01-17', '10:00', true)).ok, true, 'Sunday');
});
