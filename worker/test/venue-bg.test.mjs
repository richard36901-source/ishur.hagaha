/* 29/12 evening (venue.js): walk-ins beside the arrived count, the hosts' list, the hall view's background. Fake names only. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHallView, handleHallView, hallLinkApi, handleDoor, extrasForHosts, handleHallBg, BG_MAX_BYTES } from '../venue.js';

const TOK = '11111111-2222-3333-4444-555555555555', TOK2 = '99999999-2222-3333-4444-555555555555';
function fakeKv(init = {}) {
  const m = new Map(Object.entries(init)), meta = new Map();
  return { m, meta,
    get: async k => (m.has(k) ? (typeof m.get(k) === 'string' ? m.get(k) : null) : null),
    getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: meta.get(k) || null }),
    put: async (k, v, o) => { m.set(k, typeof v === 'string' ? v : v); if (o && o.metadata) meta.set(k, o.metadata); },
    delete: async k => { m.delete(k); meta.delete(k); },
    list: async ({ prefix }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name, metadata: meta.get(name) })), list_complete: true }) };
}
const okJson = o => new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } });
const deny = (status, error) => new Response(JSON.stringify({ ok: false, error }), { status });
const gRow = (id, name, confirmed, table) => { const r = new Array(31).fill(''); r[2] = id; r[3] = name; r[4] = '972500000101'; r[5] = confirmed; r[13] = confirmed; r[15] = 'מגיע'; r[28] = TOK; r[30] = table; return r; };
const evRow = tok => { const r = new Array(45).fill(''); r[1] = tok; r[2] = 'דנה בדיקה'; r[6] = '2027-03-20'; r[34] = 'דנה ואבי בדיקה'; return r; };
const SNAP = () => ({ events: { values: [evRow(TOK)] }, guests: { values: [gRow('G-11111111-1', 'דנה בדיקה', '2', '1'), gRow('G-11111111-2', 'אבי בדיקה', '3', '2')] } });
const sniffImage = b => (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF ? 'image/jpeg' : b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47 ? 'image/png' : null);
const deps = (kv, over = {}) => ({ okJson, deny, sniffImage, overBudget: async () => false, tokenRecord: async (e, t) => (t === TOK ? { phone: '972500000001' } : null), readSnapshot: async () => SNAP(),
  kvPrefixPar: async (env, prefix) => { const o = {}; for (const [k, v] of env.RATE.m) if (k.startsWith(prefix)) o[k.slice(prefix.length)] = v; return o; },
  ilDate: () => '2027-03-20', logEvent: async () => {}, guestKnown: async () => true, ...over });
const post = body => new Request('https://x/api', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4' }, body: JSON.stringify(body) });
const upload = (tok, bytes, name = 'hall.png', type = 'image/png') => { const fd = new FormData(); fd.append('token', tok); fd.append('file', new File([bytes], name, { type })); return new Request('https://x/api/hall-bg', { method: 'POST', body: fd }); };
const PNG = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

test('"arrived" is the listed guests only; who is not on the list is counted beside it', () => {
  const v = buildHallView(SNAP(), TOK, { arrived: { 'G-11111111-1': 2 }, extras: [{ name: 'סבתא לדוגמה', n: 2 }, { name: 'דוד בדיקה', n: 1 }] });
  assert.equal(v.totals.arrived, 2); assert.equal(v.totals.walkins, 3);
  assert.equal(buildHallView(SNAP(), TOK, {}).totals.walkins, 0);
  assert.ok(!JSON.stringify(v).includes('סבתא לדוגמה'), 'the hall gets the number, not the names');
});
test('the hall page and the hosts get the walk-ins a hostess wrote at the door; the hosts never get who wrote it', async () => {
  const kv = fakeKv({ 'staffsid:aaaaaaaaaaaaaaaaaaaaaaaa': '972500000201', 'staff:972500000201': JSON.stringify({ name: 'הילה בדיקה' }),
    'hostassign:11111111': JSON.stringify(['972500000201']), ['hostessbook:' + TOK]: JSON.stringify({ date: '2027-03-20', name: 'דנה ואבי בדיקה' }) }), env = { RATE: kv }, d = deps(kv);
  const r = await (await handleDoor(post({ s: 'aaaaaaaaaaaaaaaaaaaaaaaa', action: 'sync', adds: [{ id: 'x1234567', name: 'סבתא לדוגמה', n: 2, table: '3', at: 1800000000000 }] }), env, '', d)).json();
  assert.deepEqual(r.done.adds, ['x1234567']);
  assert.deepEqual(await extrasForHosts(env, TOK), [{ name: 'סבתא לדוגמה', n: 2, at: 1800000000000, table: '3' }]);
  const a = await hallLinkApi(env, TOK, { action: 'create' });
  const j = await (await handleHallView(post({ h: a.id }), env, '', d)).json();
  assert.equal(j.totals.walkins, 2); assert.equal(j.totals.arrived, 0);
});
test('the hosts\' list straight from the keys: name, count, time, table; nothing else', async () => {
  const kv = fakeKv(); await kv.put('doorx:' + TOK + ':x1234567', '1', { metadata: { n: 'סבתא לדוגמה', c: 2, t: '', by: 'הילה בדיקה', at: 5 } });
  await kv.put('doorx:' + TOK2 + ':x7654321', '1', { metadata: { n: 'אורח אחר', c: 1, t: '', by: 'x', at: 6 } });
  assert.deepEqual(await extrasForHosts({ RATE: kv }, TOK), [{ name: 'סבתא לדוגמה', n: 2, at: 5 }]);
});

test('hall background: nothing saved = off; a style, strength and width are kept inside their limits', async () => {
  const kv = fakeKv(), env = { RATE: kv }, d = deps(kv);
  assert.deepEqual(await (await handleHallBg(post({ token: TOK }), env, '', d)).json(), { ok: true, style: '', op: .6, w: 1400, img: false });
  assert.equal(kv.m.size, 0, 'a read writes nothing');
  const a = await (await handleHallBg(post({ token: TOK, style: 'parquet', op: 7, w: 99999 }), env, '', d)).json();
  assert.deepEqual([a.style, a.op, a.w, a.img], ['parquet', 1, 3600, false]);
  assert.equal((await handleHallBg(post({ token: TOK, style: 'url(evil)' }), env, '', d)).status, 400);
  const b = await (await handleHallBg(post({ token: TOK, style: 'image' }), env, '', d)).json();
  assert.equal(b.style, '', 'the picture style without a picture is off');
  assert.equal((await handleHallBg(post({ token: TOK2, style: 'stone' }), env, '', d)).status, 404);
  assert.equal((await handleHallBg(post({ token: 'x' }), env, '', d)).status, 404);
});
test('hall background: a picture is sniffed by its bytes, capped, kept per event and comes back only for its token', async () => {
  const kv = fakeKv(), env = { RATE: kv }, d = deps(kv);
  assert.equal((await handleHallBg(upload(TOK, new TextEncoder().encode('<svg onload=alert(1)>'), 'x.png'), env, '', d)).status, 415);
  assert.equal((await handleHallBg(upload(TOK, new Uint8Array(BG_MAX_BYTES + 1).fill(1)), env, '', d)).status, 413);
  assert.equal((await handleHallBg(upload(TOK2, PNG), env, '', d)).status, 404);
  assert.equal(kv.m.size, 0);
  const up = await (await handleHallBg(upload(TOK, PNG), env, '', d)).json();
  assert.deepEqual([up.ok, up.style, up.img], [true, 'image', true]);
  const img = await handleHallBg(post({ token: TOK, image: true }), env, '', d);
  assert.equal(img.status, 200); assert.equal(img.headers.get('Content-Type'), 'image/png'); assert.equal(img.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.deepEqual([...new Uint8Array(await img.arrayBuffer())], [...PNG]);
  assert.equal((await handleHallBg(post({ token: TOK2, image: true }), env, '', d)).status, 404);
  const keep = await (await handleHallBg(post({ token: TOK, style: 'garden' }), env, '', d)).json();
  assert.deepEqual([keep.style, keep.img], ['garden', true], 'another floor keeps the picture for later');
  const back = await (await handleHallBg(post({ token: TOK, style: 'image', op: .35 }), env, '', d)).json();
  assert.deepEqual([back.style, back.op], ['image', .35]);
  const rm = await (await handleHallBg(post({ token: TOK, remove_image: true }), env, '', d)).json();
  assert.deepEqual([rm.style, rm.img], ['', false]); assert.ok(!kv.m.has('hallbgimg:' + TOK));
  assert.equal((await handleHallBg(post({ token: TOK, image: true }), env, '', d)).status, 404);
});

test('who + where: a chosen background, a removed sketch and a hall link change are recorded; reads, sliders and refusals are not', async () => {
  const { CHANGE_ROUTES } = await import('../index.js');
  const bg = CHANGE_ROUTES['/api/hall-bg'], hl = CHANGE_ROUTES['/api/hall-link'];
  /* the wrapper asks twice: before the answer is read (an empty answer), then with the real one */
  for (const j of [{}, { ok: true }]) {
    assert.equal(bg.when({ token: 't', style: 'pool' }, j), true);
    assert.equal(bg.when({ token: 't', style: '' }, j), true, 'back to no background is a change too');
    assert.equal(bg.when({ token: 't', remove_image: true }, j), true);
    assert.equal(bg.when({ token: 't' }, j), false, 'a read');
    assert.equal(bg.when({ token: 't', image: true }, j), false, 'the picture read');
    assert.equal(bg.when({ token: 't', op: .4 }, j), false, 'a slider move');
    assert.equal(bg.when({}, j), false, 'an upload has no JSON body: it is logged by the route itself');
  }
  assert.match(bg.summary({ token: 'aaaaaaaa-1111', style: 'pool' }), /רקע האולם.*pool/);
  assert.match(bg.summary({ token: 'aaaaaaaa-1111', remove_image: true }), /הוסר/);
  assert.equal(hl.when({ action: 'create' }, {}), true, 'the first ask must not veto');
  assert.equal(hl.when({ action: 'create' }, { ok: true, changed: true }), true);
  assert.equal(hl.when({ action: 'on' }, { ok: true, changed: false }), false, 'nothing changed');
  assert.equal(hl.when({ action: 'get' }, {}), false);
  assert.equal(hl.when({}, {}), false);
});
