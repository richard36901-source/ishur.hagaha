// node --test worker/test/avatar.test.mjs — staff pictures + display names (07/12/26): who may read, who may change
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { createSession } from '../auth.js';
import { checkImage, AVATAR_KEY } from '../avatar.js';

const OWNER = 'richardtomskiy@gmail.com', SHALEV = 'shalevdrix3@gmail.com', REP = 'rep@example.com';
function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '', limit = 1000 } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().slice(0, limit).map(name => ({ name })), list_complete: true }),
    getWithMetadata: async () => ({ value: null }) };
}
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const u = (email, name, role = 'staff', pages = 'all') => JSON.stringify({ email, name, role, pages, layers: 'all', active: true });   /* pages 'all' alone = the ניהול role (roles.js fallbackRoles) */
const env = () => ({ ADMIN_KEY: 'k', RATE: kv({ ['user:' + OWNER]: u(OWNER, 'ריצארד', 'owner'), ['user:' + SHALEV]: u(SHALEV, 'שלו'), ['user:' + REP]: u(REP, 'נציג', 'staff', ['leads']) }) });
const call = (e, body, headers = {}) => worker.fetch(new Request('https://go.ishur.io/api/auth/avatar', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://ishur.io', ...headers }, body: JSON.stringify(body) }), e, ctx);
const PNG = 'data:image/png;base64,' + Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString('base64');
const JPG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]).toString('base64');

test('the image check: jpeg/png/webp by their first bytes; svg, a lie about the type, and too big are refused', () => {
  assert.equal(checkImage(PNG).ok, true);
  assert.equal(checkImage(JPG).ok, true);
  assert.equal(checkImage('data:image/webp;base64,' + Buffer.from('RIFF\0\0\0\0WEBPVP8 ').toString('base64')).ok, true);
  assert.equal(checkImage('data:image/svg+xml;base64,' + Buffer.from('<svg onload=alert(1)>').toString('base64')).error, 'bad-type');
  assert.equal(checkImage('data:image/png;base64,' + Buffer.from('<html>').toString('base64')).error, 'bad-image');
  assert.equal(checkImage('data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(600000)]).toString('base64')).error, 'too-big');
  assert.equal(checkImage('https://evil.example/x.png').error, 'bad-type');
});

test('no sign-in, a bad session, the bare admin key or a forged x-ishur-user header: nothing is read or changed', async () => {
  const e = env(); e.RATE.m.set(AVATAR_KEY(OWNER), JSON.stringify({ mime: 'image/png', b64: PNG.split(',')[1] }));
  for (const [body, h] of [[{ action: 'all' }, {}], [{ action: 'all', session: 'us.' + 'f'.repeat(64) }, {}], [{ action: 'all', admin_key: 'k' }, { 'x-admin-key': 'k' }],
    [{ action: 'all', admin_key: 'k' }, { 'x-ishur-user': OWNER }], [{ action: 'set', image: PNG, email: OWNER, admin_key: 'k' }, { 'x-ishur-user': OWNER, 'x-admin-key': 'k' }]]) {
    const r = await call(e, body, h); assert.equal(r.status, 401, JSON.stringify(h)); assert.ok(!(await r.text()).includes(PNG.split(',')[1]));
  }
  assert.equal(JSON.parse(e.RATE.m.get(AVATAR_KEY(OWNER))).b64, PNG.split(',')[1], 'unchanged');
  assert.equal((await worker.fetch(new Request('https://go.ishur.io/api/auth/avatar'), e, ctx)).status, 405, 'no GET (never an open image URL)');
});

test('a signed-in user reads everyone and sets or clears only their own picture; a manager (Shalev) sets pictures and names of others', async () => {
  const e = env(), rep = await createSession(e, REP), shalev = await createSession(e, SHALEV), owner = await createSession(e, OWNER);
  let r = await call(e, { session: rep, action: 'set', image: PNG }); assert.equal(r.status, 200);
  assert.equal(JSON.parse(e.RATE.m.get(AVATAR_KEY(REP))).mime, 'image/png');
  r = await call(e, { session: rep, action: 'set', email: OWNER, image: PNG }); assert.equal(r.status, 403); assert.ok(!e.RATE.m.has(AVATAR_KEY(OWNER)));
  r = await call(e, { session: rep, action: 'name', email: REP, name: 'x' }); assert.equal(r.status, 403, 'a name change is a manager action');
  r = await call(e, { session: rep, action: 'set', image: 'data:image/svg+xml;base64,PHN2Zz4=' }); assert.equal(r.status, 400);
  r = await (await call(e, { session: rep, action: 'all' })).json();
  assert.equal(r.manager, false); assert.equal(r.users.find(x => x.email === REP).img, PNG); assert.equal(r.users.find(x => x.email === OWNER).img, '');
  r = await call(e, { session: shalev, action: 'set', email: OWNER, image: JPG }, { 'x-ishur-session': '' }); assert.equal(r.status, 200, 'Shalev holds the ניהול role by default');
  r = await call(e, { session: shalev, action: 'name', email: REP, name: ' <b>דנה</b> ' }); assert.equal(r.status, 200);
  assert.equal(JSON.parse(e.RATE.m.get('user:' + REP)).name, 'bדנה/b');
  r = await call(e, { session: owner, action: 'clear', email: REP }); assert.equal(r.status, 200); assert.ok(!e.RATE.m.has(AVATAR_KEY(REP)));
  r = await call(e, { session: owner, action: 'set', email: 'nobody@example.com', image: PNG }); assert.equal(r.status, 404);
  r = await (await call(e, { session: owner, action: 'all' })).json(); assert.equal(r.manager, true); assert.equal(r.users.find(x => x.email === OWNER).img, JPG);
});
