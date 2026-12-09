// node --test worker/test/esign.test.mjs — our own e-sign (esign.js): no OTP; name + ת"ז + signature + agree; versions; lock; R2
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../esign.js';
import { TEMPLATE_ISHUR, TEMPLATE_INFLUENCER } from '../esign-template-ishur.js';
import { mintSession, verifySession } from '../account.js';

function kv() {
  const m = new Map();
  return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }) };
}
function r2() { const m = new Map(); return { m, put: async (k, v) => { m.set(k, v); }, get: async k => (m.has(k) ? { body: m.get(k) } : null) }; }
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json' } });
let env, slack, d;
beforeEach(() => {
  env = { RATE: kv(), AUDIT_R2: r2(), ADMIN_KEY: 'k' }; slack = [];
  d = { okJson: o => J(o), deny: (s, e) => J({ ok: false, error: e }, s), isAdmin: (e, k) => k === 'good',
    authorize: async (r, e, b) => (b.admin_key === 'good' ? { ok: true, user: 'r@x' } : { ok: false, status: 403 }),
    terms: { hash: 'abc123', updated: '2026-12-01', text: 'תקנון מלא כאן' }, template: TEMPLATE_ISHUR, pdf: async () => ({ ok: true, bytes: new Uint8Array([37, 80, 68, 70]) }),
    slack: async (e, t) => slack.push(t), business: { name: 'ishur.io' }, base: 'https://staging.ishur.io' };
});
const call = (b, h = {}) => S.handleEsign(new Request('https://go.ishur.io/api/esign', { method: 'POST', body: JSON.stringify(b), headers: { 'CF-Connecting-IP': '203.0.113.5', 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1', ...h } }), env, 'https://ishur.io', d);
const mk = async (extra = {}) => (await call({ admin_key: 'good', action: 'create', fields: { name: 'דנה כהן', phone: '0521234567', event: 'חתונה', date: '2027-03-01', guests: 300 },
  pkg: { plan: 'pro', name: 'Pro', records: 300, items: ['הזמנה בוואטסאפ'] }, price: 1490, ...extra })).json();
const dOf = link => new URL(link).searchParams.get('d');
const GOOD_ID = '000000018';

test('Israeli ID check digit', () => {
  assert.equal(S.validIsraeliId('000000018'), true);
  assert.equal(S.validIsraeliId('123456782'), true);
  assert.equal(S.validIsraeliId('123456789'), false);
  assert.equal(S.validIsraeliId('abc'), false);
  assert.equal(S.maskId('123456782'), '••••••782');
});
test('create needs the admin; stores KV + R2 draft json and pdf; the link is on staging', async () => {
  assert.equal((await call({ admin_key: 'bad', action: 'create', fields: { name: 'x y', phone: '0521234567' } })).status, 403);
  const j = await mk();
  assert.equal(j.ok, true); assert.match(j.link, /^https:\/\/staging\.ishur\.io\/sign\.html\?d=[0-9a-f]+\.[0-9a-f]+$/);
  const keys = [...env.AUDIT_R2.m.keys()];
  assert.ok(keys.some(k => /^esign\/[0-9a-f]+\/v1-draft-\d+\.json$/.test(k))); assert.ok(keys.includes(`esign/${j.item.id}/v1-draft.pdf`));
});
test('no signing without full name, valid ID, agree, signature; nothing stored as signed', async () => {
  const j = await mk(), dd = dOf(j.link);
  const base = { action: 'sign', d: dd, name: 'דנה כהן', id_no: GOOD_ID, agree: true, kind: 'type', signature: 'דנה כהן' };
  assert.equal((await (await call({ ...base, name: 'דנה' })).json()).error, 'full-name-required');
  assert.equal((await (await call({ ...base, id_no: '123456789' })).json()).error, 'bad-id-number');
  assert.equal((await (await call({ ...base, agree: false })).json()).error, 'agree-required');
  assert.equal((await (await call({ ...base, agree: 'true' })).json()).error, 'agree-required');
  assert.equal((await (await call({ ...base, signature: '' })).json()).error, 'bad-signature');
  assert.equal(JSON.parse(env.RATE.m.get('esign:' + j.item.id)).status, 'created');
});
test('view records every open; sign stores evidence, hashes, R2 signed files, Slack; then locked', async () => {
  const j = await mk(), dd = dOf(j.link), id = j.item.id;
  await call({ action: 'view', d: dd, client: { screen: '390x844', tz: 'Asia/Jerusalem' } });
  await call({ action: 'view', d: dd, client: { gps_refused: true } });
  const r = await (await call({ action: 'sign', d: dd, name: 'דנה כהן', id_no: GOOD_ID, agree: true, kind: 'type', signature: 'דנה כהן', client: { screen: '390x844', tz: 'Asia/Jerusalem', gps: { lat: 32.0853, lng: 34.7818, acc: 20 } } })).json();
  assert.equal(r.ok, true);
  const rec = JSON.parse(env.RATE.m.get('esign:' + id));
  assert.equal(rec.status, 'signed'); assert.equal(rec.opened.length, 2); assert.equal(rec.signed.ip, '203.0.113.5');
  assert.equal(rec.signed.id_no, GOOD_ID); assert.equal(rec.signed.link_phone, '972521234567'); assert.equal(rec.signed.screen, '390x844'); assert.equal(rec.signed.gps.lat, 32.0853);
  assert.match(rec.signed.doc_hash, /^[0-9a-f]{64}$/); assert.match(rec.signed.signed_hash, /^[0-9a-f]{64}$/);
  for (const ext of ['json', 'html', 'pdf']) assert.ok(env.AUDIT_R2.m.has(`esign/${id}/v1-signed.${ext}`), ext);
  const html = env.AUDIT_R2.m.get(`esign/${id}/v1-signed.html`);
  assert.match(html, /abc123/); assert.match(html, /תקנון מלא כאן/); assert.match(html, new RegExp(GOOD_ID));
  /* 09/12 Richard asked for an alert on every open: one open alert (the second view, same address inside 30 s, is a reload) + the signing */
  assert.equal(slack.length, 2); assert.match(slack[0], /נפתח/); assert.match(slack[1], /נחתם/);
  assert.equal((await call({ admin_key: 'good', action: 'update', id, fields: { name: 'x y', phone: '0521234567' } })).status, 409);
  assert.equal((await call({ action: 'sign', d: dd, name: 'דנה כהן', id_no: GOOD_ID, agree: true, kind: 'type', signature: 'xx' })).status, 409);
  const list = await (await call({ admin_key: 'good', action: 'list' })).json();
  assert.equal(list.items[0].id_masked, '••••••018'); assert.doesNotMatch(JSON.stringify(list), new RegExp(GOOD_ID));
});
test('an edit after sending makes a new version and the old link stops working; an edit before sending keeps the link', async () => {
  const j = await mk(), id = j.item.id, d1 = dOf(j.link);
  const u0 = await (await call({ admin_key: 'good', action: 'update', id, fields: { name: 'דנה כהן', phone: '0521234567' }, price: 1300 })).json();
  assert.equal(u0.new_version, false); assert.equal(dOf(u0.link), d1);
  await call({ admin_key: 'good', action: 'mark-sent', id });
  const u = await (await call({ admin_key: 'good', action: 'update', id, fields: { name: 'דנה כהן', phone: '0521234567' }, price: 1200 })).json();
  assert.equal(u.new_version, true); assert.equal(u.item.ver, 2); assert.notEqual(dOf(u.link), d1);
  assert.equal((await call({ action: 'view', d: d1 })).status, 404);
  assert.equal((await call({ action: 'view', d: dOf(u.link) })).status, 200);
  assert.ok([...env.AUDIT_R2.m.keys()].some(k => k.startsWith(`esign/${id}/v2-draft`)));
});
test('template: hostess section only with hostesses, special terms dropped when empty, empty optional fields read "—"', async () => {
  const rec0 = { id: 'a', ver: 1, fields: { name: 'דנה כהן', phone: '972521234567', event: '', date: '', guests: null, venue: '' }, pkg: { name: 'Pro', records: 300, items: [] }, addons: [],
    hostesses: 0, travel_fee: '', payment_terms: '', vat_note: 'כולל מע"מ', price: 1000, special: '', terms: { hash: 'h', updated: '2026-12-01' } };
  const t0 = S.fillTemplate(TEMPLATE_ISHUR, rec0, null);
  assert.doesNotMatch(t0, /## \d+\. דיילות/); assert.doesNotMatch(t0, /מספר דיילות/); assert.doesNotMatch(t0, /תנאים מיוחדים/); assert.match(t0, /## 7\. התקנון/); assert.match(t0, /מקום: —/); assert.doesNotMatch(t0, /\{\{/);
  const t1 = S.fillTemplate(TEMPLATE_ISHUR, { ...rec0, hostesses: 2, special: 'הנחה מיוחדת' }, null);
  assert.match(t1, /מספר דיילות: 2/); assert.match(t1, /הנחה מיוחדת/);
});
test('a blocked app account: its sessions stop working (account.js)', async () => {
  const t = await mintSession(env, '972521234567');
  const eq = (a, b) => a === b;
  assert.equal(await verifySession(env, t, eq), '972521234567');
  await env.RATE.put('acctblock:972521234567', '{}');
  assert.equal(await verifySession(env, t, eq), '');
});

test('influencer agreement: own template, signer picks the benefit and fills her pages, no client terms, alert on open', async () => {
  d.templates = { influencer: TEMPLATE_INFLUENCER }; d.business = { name: 'ishur.io', operator: 'ריצארד טומסקי, עוסק מורשה (ishur.io)' };
  const j = await (await call({ admin_key: 'good', action: 'create', kind: 'influencer', fields: { name: 'נועה לוי', phone: '0521234567', event: 'חתונה', date: '2027-03-01', venue: 'אולם' },
    inf: { code: 'NOA10', code_until: '2027-06-01' } })).json();
  assert.equal(j.ok, true); assert.equal(j.item.kind, 'influencer');
  /* his name is on it: no link until an owner, signed in as himself, approves this version */
  assert.equal(j.link, ''); assert.equal(j.needs_approval, true); assert.match(slack[0], /מחכה לאישור שלך/); slack.length = 0;
  const id = j.item.id, hidden = JSON.parse(env.RATE.m.get('esign:' + id));
  assert.equal((await call({ action: 'view', d: id + '.' + hidden.nonce })).status, 403);
  assert.equal((await call({ admin_key: 'good', action: 'mark-sent', id })).status, 403);
  d.isOwner = async (e, email) => email === 'r@x';
  d.authorize = async (r, e, b) => (b.admin_key === 'good' ? { ok: true, user: b.as === undefined ? 'r@x' : b.as } : { ok: false, status: 403 });
  assert.equal((await (await call({ admin_key: 'good', action: 'approve', id, as: '' })).json()).error, 'owner-only');          /* the bare key, no person */
  assert.equal((await (await call({ admin_key: 'good', action: 'approve', id, as: 'staff@x' })).json()).error, 'owner-only');   /* a worker */
  const ap = await (await call({ admin_key: 'good', action: 'approve', id })).json();
  assert.equal(ap.ok, true); assert.match(ap.link, /sign\.html\?d=/);
  const dd = dOf(ap.link);
  const v = await (await call({ action: 'view', d: dd })).json();
  assert.equal(v.kind, 'influencer'); assert.ok(v.ask.choice.discount15); assert.equal(v.ask.handles, true); assert.equal(v.agree, 'קראתי ואני מסכים/ה להסכם');
  assert.match(v.html, /הסכם שיתוף פעולה/); assert.match(v.html, /NOA10/); assert.match(v.html, /10% הנחה/); assert.match(v.html, /או עד 01\.06\.2027/); assert.match(v.html, /דירוג ishur\.io בגוגל/); assert.match(v.html, /תנאים מיוחדים<\/h2>\s*<p>אין<\/p>/); assert.match(v.html, /לבחירת היוצר/);
  assert.doesNotMatch(v.html, /תקנון מלא כאן/); assert.doesNotMatch(v.html, /\{\{/); assert.match(v.html, /ריצארד טומסקי/);
  assert.match(slack[0], /הסכם משפיענים נפתח.*נועה לוי/);
  const sign = x => call({ action: 'sign', d: dd, name: 'נועה לוי', id_no: GOOD_ID, agree: true, kind: 'type', signature: 'נועה לוי', ...x });
  assert.equal((await (await sign({ handles: '@noa' })).json()).error, 'choice-required');
  assert.equal((await (await sign({ choice: 'free-everything', handles: '@noa' })).json()).error, 'choice-required');
  assert.equal((await (await sign({ choice: 'hostess2for1' })).json()).error, 'handles-required');
  /* the document with her details in, before she signs: nothing saved, no signature */
  const pv = await (await call({ action: 'preview', d: dd, name: 'נועה לוי', id_no: GOOD_ID, choice: 'hostess2for1', handles: '@noa.levi' })).json();
  assert.equal(pv.ok, true); assert.match(pv.html, /@noa\.levi/); assert.match(pv.html, new RegExp(GOOD_ID)); assert.match(pv.html, /2 דיילות במחיר של דיילת אחת/); assert.doesNotMatch(pv.html, /עמוד תיעוד חתימה/);
  assert.equal(JSON.parse(env.RATE.m.get('esign:' + id)).signed, undefined);
  assert.equal((await (await call({ action: 'preview', d: dd, name: 'נועה לוי', id_no: '123', choice: 'hostess2for1', handles: '@n' })).json()).error, 'bad-id-number');
  assert.equal((await (await sign({ choice: 'hostess2for1', handles: '@noa.levi' })).json()).ok, true);
  const rec = JSON.parse(env.RATE.m.get('esign:' + id));
  assert.equal(rec.signed.choice, 'hostess2for1'); assert.equal(rec.signed.handles, '@noa.levi');
  const html = env.AUDIT_R2.m.get(`esign/${id}/v1-signed.html`);
  assert.match(html, /2 דיילות במחיר של דיילת אחת/); assert.doesNotMatch(html, /לבחירת היוצר/); assert.match(html, /@noa\.levi/); assert.match(html, /עמוד תיעוד חתימה/); assert.match(html, /פתיחות הקישור/);
  assert.doesNotMatch(html, /תקנון מלא כאן/); assert.doesNotMatch(html, /\{\{/);
  assert.ok(env.AUDIT_R2.m.has(`esign/${id}/v1-signed.pdf`));
  assert.match(slack[slack.length - 1], /הסכם משפיענים נחתם.*2 דיילות/);
  /* the kind cannot be changed by an edit, and each kind keeps its own template */
  const k = await (await call({ admin_key: 'good', action: 'create', kind: 'influencer', fields: { name: 'א ב', phone: '0521234567' }, inf: { benefit: 'discount15', handles: '@x' } })).json();
  const k1 = await (await call({ admin_key: 'good', action: 'approve', id: k.item.id })).json();
  await call({ admin_key: 'good', action: 'mark-sent', id: k.item.id });
  /* an edit after sending = a new version: the approval is asked again and the old link is dead */
  const k2 = await (await call({ admin_key: 'good', action: 'update', id: k.item.id, fields: { name: 'א ב', phone: '0521234567' }, inf: { benefit: 'discount15', handles: '@x' } })).json();
  assert.equal(JSON.parse(env.RATE.m.get('esign:' + k.item.id)).kind, 'influencer'); assert.equal(k2.needs_approval, true); assert.equal(k2.link, '');
  assert.equal((await call({ action: 'view', d: dOf(k1.link) })).status, 404);
  const k3 = await (await call({ admin_key: 'good', action: 'approve', id: k.item.id })).json();
  assert.equal((await (await call({ action: 'view', d: dOf(k3.link) })).json()).ask.choice, null);
  /* an edit BEFORE sending also cancels the approval: he approved another text */
  const e1 = await (await call({ admin_key: 'good', action: 'create', kind: 'influencer', fields: { name: 'ג ד', phone: '0521234567' }, inf: { benefit: 'discount15', handles: '@x' } })).json();
  await call({ admin_key: 'good', action: 'approve', id: e1.item.id });
  const e2 = await (await call({ admin_key: 'good', action: 'update', id: e1.item.id, fields: { name: 'ג ד', phone: '0521234567' }, inf: { benefit: 'custom', benefit_text: 'הכול בחינם', handles: '@x' } })).json();
  assert.equal(e2.item.ver, 1); assert.equal(e2.needs_approval, true); assert.equal(e2.link, '');
  /* a service agreement needs no approval */
  assert.match((await mk()).link, /sign\.html/);
  await call({ admin_key: 'good', action: 'template-save', kind: 'influencer', template: 'x'.repeat(60) });
  assert.equal((await (await call({ admin_key: 'good', action: 'template-get' })).json()).custom, false);
  assert.equal((await (await call({ admin_key: 'good', action: 'template-get', kind: 'influencer' })).json()).custom, true);
});

test('influencer agreement: the signer fills the event details the admin left empty', async () => {
  d.templates = { influencer: TEMPLATE_INFLUENCER }; d.isOwner = async () => true;
  const j = await (await call({ admin_key: 'good', action: 'create', kind: 'influencer', fields: { name: 'נועה לוי', phone: '0521234567' }, inf: { benefit: 'custom', benefit_text: 'חבילת הכל כלול עד 700 מוזמנים + 2 דיילות, מחיר 1,790 ₪', handles: '@n' } })).json();
  const ap = await (await call({ admin_key: 'good', action: 'approve', id: j.item.id })).json(), dd = dOf(ap.link);
  const v = await (await call({ action: 'view', d: dd })).json();
  assert.deepEqual({ ...v.ask }, { choice: null, handles: false, event: true, date: true, venue: true });
  const base = { d: dd, name: 'נועה לוי', id_no: GOOD_ID, agree: true, kind: 'type', signature: 'נועה לוי' };
  assert.equal((await (await call({ action: 'sign', ...base })).json()).error, 'event-required');
  assert.equal((await (await call({ action: 'sign', ...base, event: 'חתונה', date: '1.3.27', venue: 'גן' })).json()).error, 'date-required');
  assert.equal((await (await call({ action: 'sign', ...base, event: 'חתונה', date: '2027-03-01', venue: 'גן האירועים' })).json()).ok, true);
  const html = env.AUDIT_R2.m.get(`esign/${j.item.id}/v1-signed.html`);
  assert.match(html, /סוג האירוע: חתונה/); assert.match(html, /תאריך: 01\.03\.2027/); assert.match(html, /מקום: גן האירועים/); assert.match(html, /פרטי האירוע \(מילוי החותם\)/);
  assert.match(html, /ההטבה: <b>חבילת הכל כלול עד 700 מוזמנים \+ 2 דיילות, מחיר 1,790 ₪<\/b>/); assert.doesNotMatch(html, /15% הנחה על חבילת/);
});
