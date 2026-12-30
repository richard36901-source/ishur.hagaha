// node --test worker/test/vendors.test.mjs — 29/12 הספקים שלנו (vendors.js): the switch, the money rule, the daily rotation,
// what the public may see (never a phone), the join form, the back office (vendors, packages, photos, requests, bookings,
// money), who may open it, and the routes through the Worker. Fake names and fake phones only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker, { CHANGE_ROUTES } from '../index.js';
import { vendorsMode, depositOf, pickDaily, scrub, pubVendor, parseJoin, moneyOf, toIso, handleVendors, handleVendorImg, handleVendorJoin, handleVendorsAdmin, adminChanged, MAX_PHOTOS, MAX_PACKAGES, PER_GROUP } from '../vendors.js';
import { rolesOf } from '../roles.js';
import { okJson, deny, isAdmin } from '../lib.js';

const OWNER = 'owner@example.com', STAFF = 'staff@example.com', DEV = 'dev@example.com', CLIENT = '972500000101', VPH = ['972500000201', '972500000202', '972500000203', '972500000204', '972500000205'];
function kv(init = {}) { const m = new Map(Object.entries(init)), meta = new Map(); let lists = 0;
  return { m, meta, get lists() { return lists; }, get: async (k, t) => { if (!m.has(k)) return null; const v = m.get(k); return t === 'json' ? JSON.parse(v) : v; },
    put: async (k, v, o) => { m.set(k, v); if (o && o.metadata) meta.set(k, o.metadata); else meta.delete(k); }, delete: async k => { m.delete(k); meta.delete(k); },
    list: async ({ prefix = '' } = {}) => { lists++; return { keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }; },
    getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: meta.get(k) || null }) }; }
const mkEnv = (mode, extra = {}) => ({ ADMIN_KEY: 'k', ...(mode ? { VENDORS: mode } : {}), RATE: kv({ ['user:' + OWNER]: JSON.stringify({ email: OWNER, role: 'owner', active: true }),
  ['user:' + STAFF]: JSON.stringify({ email: STAFF, role: 'staff', pages: ['sales'], active: true }), ['user:' + DEV]: JSON.stringify({ email: DEV, role: 'staff', pages: ['sales'], active: true }), ['staffrole:' + DEV]: JSON.stringify({ roles: ['dev'] }), ...extra }) });
const posts = [];
const sniffImage = b => (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF ? 'image/jpeg' : b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : null);
let NOW = Date.parse('2026-12-29T10:00:00Z');
const d = { okJson, deny, isAdmin, rolesOf, sniffImage, MAX_IMAGE_BYTES: 2000, slackPost: async (_e, t) => { posts.push(t); }, now: () => NOW,
  sessionPhone: async (_e, s) => (s === 'sess-client' ? CLIENT : ''), eventsOf: async () => [{ token: 'abcdef12-0000-4000-8000-000000000000', event_name: 'חתונת בדיקה', event_date: '14.03.2027' }] };
const rq = (path, body, h = {}) => new Request('https://go.example.test' + path, { method: 'POST', headers: { 'cf-connecting-ip': '1.1.1.1', ...h }, body: JSON.stringify(body) });
const pub = async (env, body, ip) => (await handleVendors(rq('/api/vendors', body, ip ? { 'cf-connecting-ip': ip } : {}), env, '', d)).json();
const join = async (env, body, ip = '2.2.2.2') => (await handleVendorJoin(rq('/api/vendor-join', body, { 'cf-connecting-ip': ip }), env, '', d)).json();
const adm = async (env, body, who = OWNER, key = 'k') => { const r = await handleVendorsAdmin(rq('/api/vendors-admin', { admin_key: key, ...body }, who ? { 'x-ishur-user': who } : {}), env, '', d); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
const img = (env, p) => handleVendorImg(env, p);
const JPG = n => { const u = new Uint8Array(n); u[0] = 0xFF; u[1] = 0xD8; u[2] = 0xFF; return Buffer.from(u).toString('base64'); };
const FORM = { name: 'דני בדיקה', business: 'מגנטים בדיקה', category: 'magnets', areas: ['מרכז', 'ירח'], phone: '050-000-0201', price_range: '1,500 עד 2,500', link: 'instagram.com/test.magnets', consent: true };
/* an active vendor with one package and one photo, made the way the owner makes it */
async function seed(env, i = 0, over = {}) {
  const r = await adm(env, { action: 'save', vendor: { name: 'סטודיו בדיקה ' + (i + 1), contact: 'דנה בדיקה', category: 'magnets', areas: ['מרכז'], phone: VPH[i], fee_pct: 10, notes: 'הערה פנימית סודית', agreement: 'doc-123', ...over } });
  assert.equal(r.ok, true, JSON.stringify(r)); const id = r.row.id;
  await adm(env, { action: 'pkg', id, pkg: { title: 'חבילת בסיס', price: 2000, includes: '300 מגנטים, צלם אחד' } });
  await adm(env, { action: 'photo', id, data: JPG(500), w: 1200, h: 800, alt: 'מגנטים על שולחן' });
  const a = await adm(env, { action: 'save', vendor: { id, status: 'active' } }); assert.equal(a.ok, true, JSON.stringify(a));
  return id;
}

test('the switch: missing, empty, unknown and "soon" are all soon; only "on" opens; "join" opens only the join form', () => {
  assert.deepEqual([undefined, '', 'soon', 'ON ', 'yes', 'join', 'on'].map(v => vendorsMode({ VENDORS: v })), ['soon', 'soon', 'soon', 'on', 'soon', 'join', 'on']);
  assert.equal(vendorsMode({}), 'soon'); assert.equal(vendorsMode(null), 'soon');
});
test('wrangler.toml: production is "join" (30/12 Richard: the join form is open; the public page stays "soon"), staging is "on"', () => {
  const t = fs.readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8'), at = t.indexOf('[env.staging.vars]');
  assert.match(t.slice(0, at), /^VENDORS = "join"/m); assert.match(t.slice(at), /^VENDORS = "on"/m); assert.equal((t.match(/^VENDORS = /gm) || []).length, 2);
});
test('money rule: the deposit is part of the listed price, never on top of it', () => {
  assert.deepEqual(depositOf({ fee_pct: 10 }, { price: 2000 }), { price: 2000, deposit: 200, balance: 1800 });
  assert.deepEqual(depositOf({ fee_pct: 10, deposit_fixed: 350 }, { price: 2000 }), { price: 2000, deposit: 350, balance: 1650 }, 'a fixed deposit beats the percent');
  assert.deepEqual(depositOf({ fee_pct: 10, deposit_fixed: 350 }, { price: 2000, deposit: 500 }), { price: 2000, deposit: 500, balance: 1500 }, 'the package deposit beats both');
  assert.deepEqual(depositOf({ fee_pct: 10 }, { price: 2000, deposit: 0 }), { price: 2000, deposit: 0, balance: 2000 }, 'a package may carry no deposit');
  assert.deepEqual(depositOf({ deposit_fixed: 5000 }, { price: 2000 }), { price: 2000, deposit: 2000, balance: 0 }, 'never more than the price');
  assert.deepEqual(depositOf({ fee_pct: -5 }, { price: 2000, deposit: -100 }), { price: 2000, deposit: 0, balance: 2000 });
  assert.deepEqual(depositOf({ fee_pct: 12.5 }, { price: 1999 }), { price: 1999, deposit: 250, balance: 1749 });
  assert.deepEqual(depositOf({}, {}), { price: 0, deposit: 0, balance: 0 });
  for (const price of [1, 99, 1500, 2345]) for (const pct of [0, 7.5, 10, 50, 300]) { const m = depositOf({ fee_pct: pct }, { price }); assert.equal(m.deposit + m.balance, price); assert.ok(m.deposit >= 0 && m.deposit <= price); }
});
test('rotation: at most three, the same all day, the next vendor first on the next day, nobody always hidden', () => {
  const five = ['e', 'a', 'd', 'b', 'c'].map(id => ({ id }));
  const ids = day => pickDaily(five, day).map(v => v.id).join('');
  assert.equal(PER_GROUP, 3); assert.equal(ids('2026-12-29').length, 3); assert.equal(ids('2026-12-29'), ids('2026-12-29'));
  const week = ['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'].map(ids);
  assert.equal(new Set(week).size, 5, week.join(' '));
  for (let i = 1; i < week.length; i++) assert.equal(week[i][0], week[i - 1][1], 'the second of yesterday leads today');
  assert.deepEqual([...new Set(week.join(''))].sort(), ['a', 'b', 'c', 'd', 'e'], 'every vendor is shown within the cycle');
  assert.deepEqual(pickDaily([{ id: 'x' }], '2026-12-29').map(v => v.id), ['x']); assert.deepEqual(pickDaily([], '2026-12-29'), []);
  const two = [{ id: 'a' }, { id: 'b' }]; assert.notEqual(pickDaily(two, '2026-12-29')[0].id, pickDaily(two, '2026-12-30')[0].id);
});
test('public text: a phone number, a link or a WhatsApp address typed into a name or a description never reaches the public', () => {
  for (const s of ['התקשרו 050-1234567 עכשיו', 'וואטסאפ +972 50 123 4567', 'https://wa.me/972501234567', 'wa.me/972501234567', 'טלפון 03-5551234', '0501234567', 'www.example.test/x', 'tel:0501234567', '972501234567'])
    assert.ok(!/\d{5,}|wa\.me|https?:|www\.|tel:/.test(scrub(s, 200).replace(/[\s-]/g, '')), s + ' → ' + scrub(s, 200));
  assert.equal(scrub('300 מגנטים, צלם אחד, עד 4 שעות', 200), '300 מגנטים, צלם אחד, עד 4 שעות', 'ordinary numbers stay');
  const v = pubVendor({ id: 'v0000000001', name: 'סטודיו בדיקה 0501234567', category: 'magnets', areas: ['מרכז'], phone: '972500000201', contact: 'דנה', notes: 'סוד', fee_pct: 10, agreement: 'doc', status: 'active', link: 'https://example.test', price_range: 'x', flag: 'hp',
    about: 'דברו איתנו 050-1234567', packages: [{ id: 'p1', title: 'בסיס', price: 2000, includes: 'וואטסאפ 0501234567' }, { id: 'p0', title: 'בלי מחיר', price: 0 }], portfolio: [{ key: 'a'.repeat(12), w: 10, h: 5, alt: 'x' }] }, 'https://h');
  assert.deepEqual(Object.keys(v).sort(), ['about', 'areas', 'category', 'id', 'name', 'packages', 'photos']);
  assert.ok(!/0501234567|972500000201|סוד|doc|example/.test(JSON.stringify(v)), JSON.stringify(v));
  assert.deepEqual(v.packages.map(p => [p.id, p.price, p.deposit, p.balance]), [['p1', 2000, 200, 1800]]);
  assert.equal(v.photos[0].url, 'https://h/api/vendor-img/v0000000001/' + 'a'.repeat(12));
});
test('dates as the sheet writes them', () => { assert.deepEqual(['14.03.2027', '4/3/27', '2027-03-14', '', '40.40.2027'].map(toIso), ['2027-03-14', '2027-03-04', '2027-03-14', '', '']); });

for (const mode of [undefined, 'soon', 'join']) test(`switch ${mode || 'missing'}: the public gets only "soon"; no list, no request stored, no image; an interest mark is kept`, async () => {
  const env = mkEnv('on'); const id = await seed(env); const key = JSON.parse(env.RATE.m.get('vendor:' + id)).portfolio[0].key;
  assert.equal((await img(env, `/api/vendor-img/${id}/${key}`)).status, 200, 'sanity: served while on');
  if (mode) env.VENDORS = mode; else delete env.VENDORS;
  const st = await pub(env, { action: 'state', session: 'sess-client' });
  assert.deepEqual(st, { ok: true, mode: 'soon', signed: true, interested: false }, 'no event date, nothing about vendors');
  const li = await pub(env, { action: 'list' }); assert.deepEqual(li, { ok: true, mode: 'soon' });
  const before = [...env.RATE.m.keys()].filter(k => k.startsWith('vlead')).length;
  assert.deepEqual(await pub(env, { action: 'lead', session: 'sess-client', vendor: id, date: '2027-03-14' }), { ok: true, mode: 'soon' });
  assert.equal([...env.RATE.m.keys()].filter(k => k.startsWith('vlead')).length, before, 'no request stored');
  assert.equal((await img(env, `/api/vendor-img/${id}/${key}`)).status, 404);
  assert.deepEqual(await pub(env, { action: 'interest' }), { ok: true, mode: 'soon', need: 'login' }, 'no session = nothing stored');
  assert.equal(env.RATE.m.has('vinterestidx'), false);
  assert.deepEqual(await pub(env, { action: 'interest', session: 'sess-client' }), { ok: true, mode: 'soon', saved: true });
  await pub(env, { action: 'interest', session: 'sess-client' });
  assert.deepEqual(JSON.parse(env.RATE.m.get('vinterestidx')), [CLIENT]); assert.equal(JSON.parse(env.RATE.m.get('vinterest:' + CLIENT)).phone, CLIENT);
  assert.equal((await pub(env, { action: 'state', session: 'sess-client' })).interested, true);
  assert.equal((await adm(env, { action: 'list' })).vendors.length, 1, 'the back office works with the switch off');
  assert.equal((await adm(env, { action: 'photo-get', id, key })).ok, true, 'and shows the photo');
});

test('switch on: categories with up to three vendors, an area filter, the money of each package, and never a phone or an inner field', async () => {
  const env = mkEnv('on'); posts.length = 0; const ids = [];
  for (let i = 0; i < 5; i++) ids.push(await seed(env, i, i === 4 ? { areas: ['צפון'], category: 'dresses' } : i === 3 ? { areas: ['מרכז', 'שרון'] } : {}));
  await adm(env, { action: 'save', vendor: { name: 'ספק מושהה בדיקה', category: 'magnets', areas: ['מרכז'], phone: '0500000299' } });   /* status new: never public */
  const li = await pub(env, { action: 'list' }); const raw = JSON.stringify(li);
  assert.equal(li.mode, 'on'); assert.deepEqual(li.groups.map(g => [g.cat, g.total, g.vendors.length]), [['magnets', 4, 3], ['dresses', 1, 1]]);
  assert.deepEqual(li.areas, ['צפון', 'שרון', 'מרכז']);
  for (const p of [...VPH, '972500000299']) { assert.ok(!raw.includes(p) && !raw.includes('0' + p.slice(3)) && !raw.includes(p.slice(3)), 'phone ' + p); }
  assert.ok(!/הערה פנימית|doc-123|fee_pct|notes|agreement|contact|דנה בדיקה|wa\.me|tel:|"phone"|"status"/.test(raw), raw.slice(0, 300));
  const v = li.groups[0].vendors[0]; assert.deepEqual(v.packages[0], { id: v.packages[0].id, title: 'חבילת בסיס', includes: '300 מגנטים, צלם אחד', price: 2000, deposit: 200, balance: 1800 });
  assert.match(v.photos[0].url, /^https:\/\/go\.example\.test\/api\/vendor-img\/v[0-9a-f]{10}\/[0-9a-f]{12}$/);
  assert.equal(JSON.stringify(await pub(env, { action: 'list' })), raw, 'the same answer all day');
  const sharon = await pub(env, { action: 'list', area: 'שרון' }); assert.deepEqual(sharon.groups.map(g => [g.cat, g.vendors.length]), [['magnets', 1], ['dresses', 0]]);
  const day1 = li.groups[0].vendors.map(x => x.id); NOW += 86400e3; const day2 = (await pub(env, { action: 'list' })).groups[0].vendors.map(x => x.id); NOW -= 86400e3;
  assert.notDeepEqual(day1, day2, 'another day, another order'); assert.equal(day2[0], day1[1]);
  /* the photo: served for an active vendor only, by its own key only */
  const rec = JSON.parse(env.RATE.m.get('vendor:' + ids[0])), key = rec.portfolio[0].key;
  const r = await img(env, `/api/vendor-img/${ids[0]}/${key}`); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/jpeg'); assert.equal((await r.arrayBuffer()).byteLength, 500);
  assert.equal((await img(env, `/api/vendor-img/${ids[0]}/${'0'.repeat(12)}`)).status, 404); assert.equal((await img(env, `/api/vendor-img/${ids[0]}/../x`)).status, 404);
  await adm(env, { action: 'save', vendor: { id: ids[0], status: 'paused' } });
  assert.equal((await img(env, `/api/vendor-img/${ids[0]}/${key}`)).status, 404, 'a paused vendor has no public photo');
  assert.ok(!JSON.stringify(await pub(env, { action: 'list' })).includes(ids[0]), 'and is not listed');
});

test('a request ("בדיקת תאריך"): needs the client session, stores who asked, one Slack line without a phone, and a flood is dropped', async () => {
  const env = mkEnv('on'); posts.length = 0; const id = await seed(env); const pkg = JSON.parse(env.RATE.m.get('vendor:' + id)).packages[0].id;
  assert.deepEqual(await pub(env, { action: 'state', session: 'sess-client' }), { ok: true, mode: 'on', signed: true, interested: false, event_date: '2027-03-14' });
  assert.deepEqual(await pub(env, { action: 'state' }), { ok: true, mode: 'on', signed: false, interested: false });
  assert.deepEqual(await pub(env, { action: 'lead', vendor: id, pkg, date: '2027-03-14' }), { ok: true, mode: 'on', need: 'login' });
  assert.equal(env.RATE.m.has('vleadidx'), false);
  assert.deepEqual(await pub(env, { action: 'lead', session: 'sess-client', vendor: id, pkg, date: '2027-03-14', note: 'אפשר <b>בערב</b>?' }), { ok: true, mode: 'on', sent: true });
  const keys = JSON.parse(env.RATE.m.get('vleadidx')); assert.equal(keys.length, 1); const l = JSON.parse(env.RATE.m.get('vlead:' + keys[0]));
  assert.deepEqual([l.vendor, l.pkg, l.price, l.deposit, l.date, l.phone, l.name, l.t8, l.state, l.note], [id, pkg, 2000, 200, '2027-03-14', CLIENT, 'חתונת בדיקה', 'abcdef12', 'new', 'אפשר b בערב /b ?']);
  assert.match(keys[0], new RegExp('^' + id + ':\\d+$'));
  assert.equal(posts.length, 1); assert.ok(!posts[0].includes(CLIENT) && !posts[0].includes('0500000101') && !VPH.some(p => posts[0].includes(p)), posts[0]);
  assert.deepEqual(await pub(env, { action: 'lead', session: 'sess-client', vendor: 'v0000000000' }), { ok: true, mode: 'on', sent: false }, 'an unknown vendor stores nothing');
  NOW += 5; assert.equal((await pub(env, { action: 'lead', session: 'sess-client', vendor: id, date: '2020-01-01' })).sent, true);
  assert.equal(JSON.parse(env.RATE.m.get('vlead:' + JSON.parse(env.RATE.m.get('vleadidx'))[0])).date, '', 'a past date is dropped');
  for (let i = 0; i < 12; i++) { NOW += 5; await pub(env, { action: 'lead', session: 'sess-client', vendor: id }); }
  assert.equal(JSON.parse(env.RATE.m.get('vleadidx')).length, 10, 'ten requests a day per client, the rest are dropped quietly');
  NOW = Date.parse('2026-12-29T10:00:00Z');
});

test('join form: closed on "soon" (nothing stored); open on "join" and "on": a new vendor, never an overwrite, cleaned, flood-guarded', async () => {
  let env = mkEnv('soon'); posts.length = 0;
  assert.equal((await join(env, { action: 'state' })).open, false);
  assert.equal((await join(env, FORM)).ok, true); assert.equal([...env.RATE.m.keys()].some(k => k.startsWith('vendor')), false, 'soon: nothing stored'); assert.equal(posts.length, 0);
  for (const mode of ['join', 'on']) {
    env = mkEnv(mode); posts.length = 0;
    const st = await join(env, { action: 'state' }); assert.equal(st.open, true); assert.equal(st.cats.magnets, 'צלמי מגנטים');
    for (const [k, v] of [['name', 'ד'], ['business', ''], ['category', 'x'], ['areas', ['ירח']], ['phone', '03-5551234'], ['consent', false]]) assert.deepEqual(await join(env, { ...FORM, [k]: v }), { ok: false, field: k });
    assert.equal(env.RATE.m.has('vendoridx'), false);
    assert.equal((await join(env, FORM)).ok, true);
    const ids = JSON.parse(env.RATE.m.get('vendoridx')); assert.equal(ids.length, 1); const v = JSON.parse(env.RATE.m.get('vendor:' + ids[0]));
    assert.deepEqual([v.name, v.contact, v.category, v.areas, v.phone, v.status, v.link, v.src, v.packages, v.portfolio], ['מגנטים בדיקה', 'דני בדיקה', 'magnets', ['מרכז'], '972500000201', 'new', 'https://instagram.com/test.magnets', 'join', [], []]);
    assert.ok(v.consent_at); assert.equal(env.RATE.m.get('vendorph:972500000201'), ids[0]);
    assert.equal(posts.length, 1); assert.ok(!posts[0].includes('972500000201') && !posts[0].includes('0500000201'), 'no phone in Slack');
    await adm(env, { action: 'save', vendor: { id: ids[0], notes: 'דיברנו' } });
    assert.equal((await join(env, { ...FORM, business: 'שם אחר בדיקה' })).ok, true);
    assert.equal(JSON.parse(env.RATE.m.get('vendoridx')).length, 1); assert.equal(JSON.parse(env.RATE.m.get('vendor:' + ids[0])).name, 'מגנטים בדיקה', 'the same phone never overwrites');
    assert.equal(JSON.parse(env.RATE.m.get('vendor:' + ids[0])).notes, 'דיברנו'); assert.equal(posts.length, 1);
    assert.equal(JSON.stringify(await pub(env, { action: 'list' })).includes(ids[0]), false, 'a new vendor is never public before the owner activates it');
  }
  for (const link of ['javascript:alert(1)', 'data:text/html,x', 'https://x.test/"onmouseover=', 'ftp://x.test/a']) assert.equal(parseJoin({ ...FORM, link }).link, '', link);
  assert.equal(parseJoin({ ...FORM, business: '<img src=x onerror=1>סטודיו' }).name.includes('<'), false);
  /* the honeypot and a burst from one address are stored with a flag and no Slack line; past 60 an hour nothing is stored */
  env = mkEnv('on'); posts.length = 0;
  await join(env, { ...FORM, website: 'http://spam.test' }); assert.equal(JSON.parse(env.RATE.m.get('vendor:' + JSON.parse(env.RATE.m.get('vendoridx'))[0])).flag, 'hp'); assert.equal(posts.length, 0);
  for (let i = 0; i < 70; i++) await join(env, { ...FORM, phone: '05000003' + String(i).padStart(2, '0') }, '9.9.9.9');
  const all = JSON.parse(env.RATE.m.get('vendoridx')); assert.equal(all.length, 61, '1 + 60 from the one address');
  assert.equal(all.map(i => JSON.parse(env.RATE.m.get('vendor:' + i))).filter(v => v.flag === 'flood').length, 54); assert.equal(posts.length, 6);
});

test('back office: only the owner and an admin; a bad key is refused', async () => {
  const env = mkEnv('soon');
  assert.equal((await adm(env, { action: 'list' }, OWNER, 'bad')).status, 403);
  assert.equal((await adm(env, { action: 'list' }, STAFF)).error, 'admin-only'); assert.equal((await adm(env, { action: 'list' }, DEV)).error, 'admin-only');
  assert.equal((await adm(env, { action: 'save', vendor: { name: 'סטודיו בדיקה', category: 'magnets', phone: VPH[0] } }, STAFF)).error, 'admin-only'); assert.equal(env.RATE.m.has('vendoridx'), false);
  assert.equal((await adm(env, { action: 'list' }, '')).ok, true, 'the admin key with no signed-in user = the owner');
  assert.equal((await adm(env, { action: 'nope' })).status, 400);
});

test('back office: add, edit, status rules, one vendor per phone, packages', async () => {
  const env = mkEnv('soon');
  for (const [v, err] of [[{ name: 'ס', category: 'magnets', phone: VPH[0] }, 'name'], [{ name: 'סטודיו בדיקה', category: 'x', phone: VPH[0] }, 'category'], [{ name: 'סטודיו בדיקה', category: 'magnets', phone: '03-5551234' }, 'phone']]) assert.equal((await adm(env, { action: 'save', vendor: v })).error, err);
  const a = await adm(env, { action: 'save', vendor: { name: 'סטודיו בדיקה', category: 'magnets', areas: ['מרכז', 'ירח'], phone: '050-000-0201', fee_pct: 10 } });
  assert.deepEqual([a.ok, a.changed, a.row.status, a.row.areas, a.row.phone, a.row.src], [true, true, 'new', ['מרכז'], VPH[0], 'admin']); const id = a.row.id;
  assert.match(a.log, /ספק חדש · סטודיו בדיקה/);
  assert.equal((await adm(env, { action: 'save', vendor: { id, name: 'סטודיו בדיקה' } })).changed, false, 'a repeat is not a change');
  assert.equal((await adm(env, { action: 'save', vendor: { id, status: 'active' } })).error, 'packages', 'no package = cannot go public');
  assert.equal((await adm(env, { action: 'save', vendor: { name: 'מתחרה בדיקה', category: 'photo', phone: VPH[0] } })).error, 'phone-taken');
  assert.equal((await adm(env, { action: 'pkg', id, pkg: { title: 'ב', price: 100 } })).error, 'title'); assert.equal((await adm(env, { action: 'pkg', id, pkg: { title: 'בסיס', price: 0 } })).error, 'price');
  const p = await adm(env, { action: 'pkg', id, pkg: { title: 'בסיס', price: 2000, includes: '300 מגנטים', deposit: 5000 } }); const pid = p.row.packages[0].id;
  assert.deepEqual(p.row.money, [{ id: pid, price: 2000, deposit: 2000, balance: 0 }], 'a deposit is cut to the price');
  const p2 = await adm(env, { action: 'pkg', id, pkg: { id: pid, title: 'בסיס', price: 2000, includes: '300 מגנטים', deposit: '' } }); assert.deepEqual(p2.row.money, [{ id: pid, price: 2000, deposit: 200, balance: 1800 }]);
  assert.equal((await adm(env, { action: 'pkg', id, pkg: { id: pid, title: 'בסיס', price: 2000, includes: '300 מגנטים', deposit: '' } })).changed, false);
  for (let i = 1; i < MAX_PACKAGES; i++) assert.equal((await adm(env, { action: 'pkg', id, pkg: { title: 'חבילה ' + i, price: 1000 + i } })).ok, true);
  assert.equal((await adm(env, { action: 'pkg', id, pkg: { title: 'אחת יותר מדי', price: 1 } })).error, 'full');
  const act = await adm(env, { action: 'save', vendor: { id, status: 'active' } }); assert.equal(act.row.status, 'active'); assert.match(act.log, /פעיל/);
  assert.equal((await adm(env, { action: 'save', vendor: { id, areas: [] } })).error, 'areas');
  for (const q of (await adm(env, { action: 'list' })).vendors[0].packages.slice(1)) await adm(env, { action: 'pkg-del', id, pkg_id: q.id });
  assert.equal((await adm(env, { action: 'pkg-del', id, pkg_id: pid })).error, 'packages', 'the last package of an active vendor stays');
  /* a new phone frees the old one */
  await adm(env, { action: 'save', vendor: { id, phone: VPH[1] } });
  assert.equal(env.RATE.m.has('vendorph:' + VPH[0]), false); assert.equal(env.RATE.m.get('vendorph:' + VPH[1]), id);
  const li = await adm(env, { action: 'list' }); assert.equal(li.vendors.length, 1); assert.equal(li.mode, 'soon'); assert.equal(li.vendors[0].phone, VPH[1], 'the owner sees the phone');
});

test('photos: JPG or PNG only, the size cap, at most MAX_PHOTOS per vendor counted on the record (never by list())', async () => {
  const env = mkEnv('soon'); const a = await adm(env, { action: 'save', vendor: { name: 'סטודיו בדיקה', category: 'magnets', phone: VPH[0] } }); const id = a.row.id;
  assert.equal((await adm(env, { action: 'photo', id, data: JPG(2001) })).error, 'image-too-large', 'MAX + 1 bytes');
  assert.equal((await adm(env, { action: 'photo', id, data: JPG(2000) })).ok, true, 'exactly MAX');
  assert.equal((await adm(env, { action: 'photo', id, data: Buffer.from('<svg onload=alert(1)>').toString('base64') })).error, 'unsupported-image');
  assert.equal((await adm(env, { action: 'photo', id, data: Buffer.from('GIF89a........').toString('base64') })).error, 'unsupported-image');
  assert.equal((await adm(env, { action: 'photo', id, data: '%%%not base64%%%' })).error, 'unsupported-image'); assert.equal((await adm(env, { action: 'photo', id, data: '' })).error, 'unsupported-image');
  assert.equal((await adm(env, { action: 'photo', id, data: 'A'.repeat(4000) })).error, 'image-too-large', 'refused by length before decoding');
  const lists = env.RATE.lists;
  for (let i = 1; i < MAX_PHOTOS; i++) assert.equal((await adm(env, { action: 'photo', id, data: 'data:image/jpeg;base64,' + JPG(40), w: 100, h: 50, alt: 'תמונה ' + i })).ok, true);
  const over = await adm(env, { action: 'photo', id, data: JPG(40) }); assert.equal(over.error, 'full', 'cap + 1'); assert.equal(env.RATE.lists, lists, 'no list() on the upload path');
  assert.equal([...env.RATE.m.keys()].filter(k => k.startsWith('vimg:' + id + ':')).length, MAX_PHOTOS);
  const rec = JSON.parse(env.RATE.m.get('vendor:' + id)); assert.equal(rec.portfolio.length, MAX_PHOTOS); assert.deepEqual([rec.portfolio[1].w, rec.portfolio[1].h, rec.portfolio[1].alt], [100, 50, 'תמונה 1']);
  assert.equal(env.RATE.meta.get(`vimg:${id}:${rec.portfolio[0].key}`).mime, 'image/jpeg');
  const g = await adm(env, { action: 'photo-get', id, key: rec.portfolio[0].key }); assert.equal(Buffer.from(g.data, 'base64').length, 2000); assert.equal(g.changed, false);
  const del = await adm(env, { action: 'photo-del', id, key: rec.portfolio[0].key }); assert.equal(del.row.portfolio.length, MAX_PHOTOS - 1); assert.equal(env.RATE.m.has(`vimg:${id}:${rec.portfolio[0].key}`), false);
  assert.equal((await adm(env, { action: 'photo-del', id, key: rec.portfolio[0].key })).changed, false);
  assert.equal((await adm(env, { action: 'photo', id, data: JPG(40) })).ok, true, 'room again after a delete');
});

test('requests, bookings and money: frozen prices, "מקדמה שולמה" by hand needs a reference, nothing is owed to a vendor', async () => {
  const env = mkEnv('on'); const id = await seed(env); const pkg = JSON.parse(env.RATE.m.get('vendor:' + id)).packages[0].id;
  await pub(env, { action: 'lead', session: 'sess-client', vendor: id, pkg, date: '2027-03-14' });
  let li = await adm(env, { action: 'list' }); assert.equal(li.leads.length, 1); const key = li.leads[0].key; assert.equal(li.leads[0].phone, CLIENT);
  assert.equal((await adm(env, { action: 'lead-set', key, state: 'x' })).error, 'bad-state');
  const n = await adm(env, { action: 'lead-set', key, state: 'handled', team_note: 'דיברנו, מחכים לספק' }); assert.deepEqual([n.changed, n.lead.state, n.lead.team_note], [true, 'handled', 'דיברנו, מחכים לספק']);
  assert.equal((await adm(env, { action: 'lead-set', key, state: 'handled' })).changed, false);
  const bk = await adm(env, { action: 'book-new', lead: key }); assert.equal(bk.ok, true, JSON.stringify(bk)); const bid = bk.book.id;
  assert.deepEqual([bk.book.price, bk.book.deposit, bk.book.balance, bk.book.state, bk.book.client_phone, bk.book.date, bk.book.pay, bk.lead.state, bk.lead.book],
    [2000, 200, 1800, 'requested', CLIENT, '2027-03-14', { status: 'none', method: '', ref: '', at: '', by: '', link_id: null, link_url: null }, 'booked', bid]);
  assert.equal((await adm(env, { action: 'book-new', lead: key })).changed, false, 'one booking per request');
  await adm(env, { action: 'pkg', id, pkg: { id: pkg, title: 'חבילת בסיס', price: 3000 } });
  assert.equal(JSON.parse(env.RATE.m.get('vbook:' + bid)).price, 2000, 'a later price change never moves an open booking');
  assert.equal((await adm(env, { action: 'book-set', id: bid, state: 'vendor-confirmed' })).book.state, 'vendor-confirmed');
  assert.equal((await adm(env, { action: 'book-set', id: bid, state: 'deposit-paid' })).error, 'ref', 'no reference, no mark');
  assert.equal(JSON.parse(env.RATE.m.get('vbook:' + bid)).pay.status, 'none');
  assert.equal((await adm(env, { action: 'book-set', id: bid, refund_ref: 'R1' })).error, 'not-paid');
  const paid = await adm(env, { action: 'book-set', id: bid, state: 'deposit-paid', pay_ref: 'קבלה 1001' });
  assert.deepEqual([paid.book.state, paid.book.pay.status, paid.book.pay.method, paid.book.pay.ref, paid.book.pay.by], ['deposit-paid', 'paid', 'manual', 'קבלה 1001', OWNER]); assert.match(paid.log, /מקדמה שולמה · ₪200 · אסמכתא קבלה 1001/);
  assert.equal((await adm(env, { action: 'book-set', id: bid, state: 'requested' })).error, 'paid');
  /* a second booking, made by hand without a request, paid the next month */
  const b2 = await adm(env, { action: 'book-new', vendor: id, pkg, client_name: 'רון בדיקה', client_phone: '050-000-0102', date: '2027-04-01' }); assert.deepEqual([b2.book.price, b2.book.deposit], [3000, 300]);
  assert.equal((await adm(env, { action: 'book-new', vendor: id, client_phone: '0500000102' })).error, 'pkg');
  NOW = Date.parse('2027-01-10T10:00:00Z'); await adm(env, { action: 'book-set', id: b2.book.id, state: 'deposit-paid', pay_ref: 'העברה 77' });
  li = await adm(env, { action: 'list' });
  assert.deepEqual(li.money.rows.map(r => [r.month, r.n, r.deposits, r.refunded, r.net]), [['2027-01', 1, 300, 0, 300], ['2026-12', 1, 200, 0, 200]]);
  assert.deepEqual([li.money.deposits, li.money.net, li.money.owed_to_vendors], [500, 500, 0]);
  assert.equal((await adm(env, { action: 'book-set', id: b2.book.id, refund_ref: 'R1' })).error, 'not-cancelled');
  await adm(env, { action: 'book-set', id: b2.book.id, state: 'cancelled' });
  const rf = await adm(env, { action: 'book-set', id: b2.book.id, refund_ref: 'זיכוי 5' }); assert.equal(rf.book.refund.ref, 'זיכוי 5');
  li = await adm(env, { action: 'list' }); assert.deepEqual([li.money.deposits, li.money.refunded, li.money.net], [500, 300, 200]);
  const un = await adm(env, { action: 'book-set', id: bid, unpay: true }); assert.deepEqual([un.book.pay.status, un.book.state], ['none', 'vendor-confirmed']);
  env.RATE.m.set('vbook:' + bid, JSON.stringify({ ...un.book, state: 'deposit-paid', pay: { status: 'paid', method: 'grow', ref: 'x', at: '2027-01-10T10:00:00.000Z', by: 'grow', link_id: 'L1', link_url: null } }));
  assert.equal((await adm(env, { action: 'book-set', id: bid, unpay: true })).error, 'not-manual', 'a payment that came through a pay link is not taken back by hand');
  assert.deepEqual(moneyOf([{ vendor: 'v1', deposit: 100, pay: { status: 'none' } }, null]).rows, []);
  NOW = Date.parse('2026-12-29T10:00:00Z');
});

test('the index heals: a record whose index write was lost still shows, and is put back', async () => {
  const env = mkEnv('soon'); const id = await seed(env); env.RATE.m.set('vendoridx', '[]');
  const li = await adm(env, { action: 'list' }); assert.equal(li.vendors.length, 1); assert.deepEqual(JSON.parse(env.RATE.m.get('vendoridx')), [id]);
});

test('change log: a write is a change, a list or a repeat is not; the photo bytes never reach the log', () => {
  const spec = CHANGE_ROUTES['/api/vendors-admin']; assert.ok(spec);
  assert.equal(spec.when({ action: 'save' }, {}), true, 'the first ask, before the answer exists'); assert.equal(spec.when({ action: 'save' }, { ok: true, changed: true }), true);
  assert.equal(spec.when({ action: 'save' }, { ok: true, changed: false }), false); assert.equal(spec.when({ action: 'list' }, {}), false); assert.equal(spec.when({ action: 'photo-get' }, {}), false); assert.equal(spec.when({}, {}), false);
  assert.equal(adminChanged({ action: 'book-set' }, { changed: true }), true);
  assert.equal(spec.summary({ action: 'save' }, { log: 'ספק חדש · סטודיו בדיקה' }), 'ספקים: ספק חדש · סטודיו בדיקה');
  assert.ok(!JSON.stringify(spec.details({ action: 'photo', id: 'v0000000001', data: 'AAAA'.repeat(50) })).includes('AAAA'));
});

test('through the Worker: the four routes answer, the switch holds, and a write lands in the change log', async () => {
  const env = mkEnv(undefined); const ctx = { waitUntil: p => p };
  const call = async (path, body, method = 'POST') => worker.fetch(new Request('https://go.ishur.io' + path, { method, headers: { 'Content-Type': 'application/json', Origin: 'https://ishur.io' }, ...(body ? { body: JSON.stringify(body) } : {}) }), env, ctx);
  assert.deepEqual(await (await call('/api/vendors', { action: 'list' })).json(), { ok: true, mode: 'soon' });
  assert.equal((await (await call('/api/vendor-join', { action: 'state' })).json()).open, false);
  assert.equal((await call('/api/vendors-admin', { action: 'list', admin_key: 'bad' })).status, 403);
  const a = await (await call('/api/vendors-admin', { action: 'save', admin_key: 'k', vendor: { name: 'סטודיו בדיקה', category: 'magnets', phone: VPH[0] } })).json();
  assert.equal(a.ok, true, JSON.stringify(a));
  assert.equal((await call(`/api/vendor-img/${a.row.id}/${'0'.repeat(12)}`, null, 'GET')).status, 404);
  const logged = [...env.RATE.m.entries()].filter(([k, v]) => /^(change|chg)/.test(k) && String(v).includes('ספקים: ספק חדש'));
  assert.ok(logged.length >= 1, 'change log keys: ' + [...env.RATE.m.keys()].filter(k => !/^(user:|vendor|vip|kvm|meter)/.test(k)).join(' ').slice(0, 300));
});

test('through the Worker with the switch on: a public caller with no key gets the list, a request sheet answer and the photo', async () => {
  const env = mkEnv('on'); const ctx = { waitUntil: p => p };
  const call = async (path, body, method = 'POST') => worker.fetch(new Request('https://go.ishur.io' + path, { method, headers: { 'Content-Type': 'application/json', Origin: 'https://ishur.io' }, ...(body ? { body: JSON.stringify(body) } : {}) }), env, ctx);
  const admin = async b => (await call('/api/vendors-admin', { admin_key: 'k', ...b })).json();
  const a = await admin({ action: 'save', vendor: { name: 'סטודיו בדיקה', category: 'magnets', areas: ['מרכז'], phone: VPH[0], fee_pct: 10 } }); assert.equal(a.ok, true, JSON.stringify(a));
  const id = a.row.id; assert.equal((await admin({ action: 'pkg', id, pkg: { title: 'חבילת בסיס', price: 2000 } })).ok, true);
  const ph = await admin({ action: 'photo', id, data: JPG(500), w: 900, h: 600 }); assert.equal(ph.ok, true, JSON.stringify(ph));
  assert.equal((await admin({ action: 'save', vendor: { id, status: 'active' } })).ok, true);
  const r = await call('/api/vendors', { action: 'list' }); assert.equal(r.status, 200);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), 'https://ishur.io', 'the public answer carries the site origin');
  const text = await r.text(), j = JSON.parse(text);
  assert.equal(j.mode, 'on'); assert.equal(j.groups[0].vendors[0].id, id);
  assert.ok(!text.includes(VPH[0]) && !text.includes('0' + VPH[0].slice(3)) && !/"phone"/.test(text), 'no vendor phone in the answer that goes through the Worker');
  const url = new URL(j.groups[0].vendors[0].photos[0].url); assert.equal(url.origin, 'https://go.ishur.io');
  const img = await call(url.pathname, null, 'GET'); assert.equal(img.status, 200); assert.equal(img.headers.get('Content-Type'), 'image/jpeg'); assert.equal((await img.arrayBuffer()).byteLength, 500);
  assert.equal((await (await call('/api/vendors', { action: 'lead', vendor: id, date: '2027-03-14' })).json()).need, 'login', 'no session: the request asks to sign in');
  assert.equal((await (await call('/api/vendor-join', { action: 'state' })).json()).open, true);
});
