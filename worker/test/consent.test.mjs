// node --test worker/test/consent.test.mjs — proof that a client accepted the terms (consent.js, Richard 28/11):
// "אני רוצה שתתעד... כל מה שאנחנו צריכים כדי להוכיח שהם ראו את זה וסימנו, שאחרי זה לא יגידו לי 'לא ידעתי'".
// Purchase tick → tied to the payment; the end of the event setup refuses a client without the tick; the board refuses
// a client with no acceptance; the team never ticks; records chain and show tampering; a terms version is kept once;
// an event keeps the version of its purchase. Through the real Worker fetch() wherever a route exists.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import * as C from '../consent.js';
import { TERMS, TEXT } from '../terms-version.js';
import { build } from '../../scripts/build-terms-version.mjs';
import { readFileSync } from 'node:fs';
import { mintSession } from '../account.js';

function kv(init = {}, opt = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: async k => { if (opt.failGet && opt.failGet(k)) throw new Error('kv down'); return m.has(k) ? m.get(k) : null; },
    put: async (k, v) => { if (opt.failPut && opt.failPut(k)) throw new Error('kv put failed'); m.set(k, typeof v === 'string' ? v : String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }), getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: null }) };
}
function r2() {
  const m = new Map(), puts = [];
  return { m, puts, put: async (k, v, o) => { puts.push(k); m.set(k, { v: String(v), o }); }, get: async k => m.has(k) ? { text: async () => m.get(k).v } : null, head: async k => m.has(k) ? {} : null, delete: async k => { m.delete(k); } };
}
const TOK = 'aaaaaaaa-1111-4222-8333-444444444444', TOK2 = 'bbbbbbbb-1111-4222-8333-444444444444';
const US = 'us.' + 'a'.repeat(64);
const day = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(Date.now() + n * 864e5));
const evRow = tok => { const r = Array(47).fill(''); r[1] = tok; r[2] = 'דנה כהן'; r[3] = '0521234567'; r[5] = 'חתונה'; r[6] = day(30); r[7] = 'כן'; r[31] = 'הכל כלול'; r[34] = 'החתונה'; return r; };
const SNAP = { events: { values: [evRow(TOK), evRow(TOK2)] }, guests: { values: [] }, leads: { values: [] } };
let realFetch, hooks = [];
before(() => { realFetch = globalThis.fetch; globalThis.fetch = async (url, o) => { const u = String(url); hooks.push({ u, body: o && o.body });
  if (u === 'https://hook.test/status') return new Response(JSON.stringify(SNAP));
  if (u === 'https://hook.test/grow') return new Response(JSON.stringify({ url: 'https://pay.grow.test/abc' }));
  return new Response('{}'); }; });
after(() => { globalThis.fetch = realFetch; });
const tokenRec = JSON.stringify({ phone: '972521234567', name: 'דנה כהן', clientId: 'c1' });
const env = (init = {}, extra = {}, opt = {}) => ({ ADMIN_KEY: 'k', APP_KEY: 'app', HOOK_STATUS: 'https://hook.test/status', HOOK_EVENTS: 'https://hook.test/events', GROW_LINK_HOOK: 'https://hook.test/grow', RAFFLE: JSON.stringify({ on: false }), AUDIT_R2: r2(),
  RATE: kv({ ['token:' + TOK]: tokenRec, ['token:' + TOK2]: tokenRec, ['usess:' + 'a'.repeat(64)]: JSON.stringify({ email: 'shalev@ishur.io', at: new Date().toISOString() }), 'user:shalev@ishur.io': JSON.stringify({ email: 'shalev@ishur.io', name: 'שלו', role: 'admin', active: true }), ...init }, opt), ...extra });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const HDR = { 'CF-Connecting-IP': '9.9.9.9', 'CF-IPCountry': 'IL', 'User-Agent': 'Mozilla/5.0 (iPhone) Test', Origin: 'https://ishur.io' };
const post = (e, path, body, headers = {}) => worker.fetch(new Request('https://go.ishur.io' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...HDR, ...headers }, body: JSON.stringify(body) }), e, ctx);
const stamp = async e => { const nonce = 'n' + Math.random(), ts = String(Date.now()); const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${e.APP_KEY}|${nonce}|${ts}`)); return { app: 'x', nonce, stamp_ts: ts, sig: [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('') }; };
const stamped = async (e, body) => ({ ...body, ...(await stamp(e)) });
/* the wizard's last step: a multipart settings save */
const setup = async (e, tok, consent, headers = {}) => {
  const fd = new FormData();
  const f = { event_type: 'event_setup', token: tok, occasion: 'wedding', name1: 'דנה', name2: 'יוסי', event_date: day(30), reception_time: '19:30', venue_name: 'האולם', venue_city: 'חיפה', ...(await stamp(e)) };
  for (const [k, v] of Object.entries(f)) fd.append(k, v);
  if (consent) fd.append('consent', typeof consent === 'string' ? consent : JSON.stringify(consent));
  return worker.fetch(new Request('https://go.ishur.io/api/event', { method: 'POST', headers: { ...HDR, ...headers }, body: fd }), e, ctx);
};
const now = () => new Date().toISOString();
const tick = (kind, lang = 'he', more = {}) => ({ ticked: true, sentence: C.sentenceOf(lang, kind), lang, page: 'https://ishur.io/upload.html?t=' + TOK, via: 'inline', screen: '390x844@3', opened: now(), opens: 1, end: now(), tick: now(), go: now(), ...more });
const chainOf = async (e, subject) => C.readChain(e, subject);
const statusOf = (e, tok, headers) => post(e, '/api/status', { token: tok }, headers);

/* ── the generated files ── */
test('terms-version.js and the page texts are in step with terms.html and i18n/consent.json (run scripts/build-terms-version.mjs after a change)', async () => {
  const out = await build();
  for (const f of ['worker/terms-version.js', 'assets/consent-text.js', 'app/www/consent-text.js', 'app/www/consent-gate.js']) assert.equal(readFileSync(new URL('../../' + f, import.meta.url), 'utf8'), out[f], f + ' is behind its source');
  const v = await C.termsVersionOf(readFileSync(new URL('../../terms.html', import.meta.url), 'utf8'));
  assert.equal(v.hash, TERMS.hash); assert.equal(v.text, TERMS.text);
  assert.match(TERMS.updated, /^\d{2}\.\d{2}\.\d{4}$/, 'the "עודכן" line is a full date');
  assert.equal(Object.keys(TEXT).length, 9, 'Hebrew + 8 languages');
  for (const l of Object.keys(TEXT)) for (const k of ['s', 'b', 'need', 'staff', 'title', 'text', 'title2', 'text2', 'go', 'later', 'fail', 'help', 'team']) assert.ok(TEXT[l][k] && String(TEXT[l][k]).length, l + '.' + k);
  assert.equal(C.sentenceOf('he', 'setup'), 'קראתי את תנאי השימוש ואני מסכים/ה להם');
  assert.equal(C.sentenceOf('he', 'board'), 'אני מאשר/ת את תנאי השימוש בלוח הבקרה');
});

test('terms.html: the list clause covers a message or a call, the acceptance is said to be recorded, the evidence is kept 7 years and not deleted on request', () => {
  const t = TERMS.text;
  assert.match(t, /מצפים באופן סביר לקבל ממנו או מטעמו הזמנה לאירוע, בהודעה או בשיחת טלפון/);
  assert.equal((t.match(/מצפים באופן סביר/g) || []).length, 1, 'the clause is not duplicated');
  assert.match(t, /מתועדת פעמיים: בעת הרכישה, ושוב בסיום הגדרת האירוע או בכניסה הראשונה ללוח הבקרה/);
  assert.match(t, /כתובת ה-IP/); assert.match(t, /7 שנים/); assert.match(t, /אינן נמחקות לפי בקשה/);
});

/* ── the chain ── */
test('hash chain: verifies, and a changed, removed or reordered record shows', async () => {
  const a = await C.seal({ id: '1', kind: 'purchase', x: 1 }, ''), b = await C.seal({ id: '2', kind: 'setup', x: 2 }, a.hash), c = await C.seal({ id: '3', kind: 'board', x: 3 }, b.hash);
  assert.equal((await C.verifyChain([a, b, c])).ok, true);
  assert.deepEqual((await C.verifyChain([a, { ...b, x: 9 }, c])).results.map(r => r.ok), [true, false, true], 'an edited record fails');
  assert.equal((await C.verifyChain([a, c])).ok, false, 'a removed record breaks the next one');
  assert.equal((await C.verifyChain([b, a, c])).ok, false);
  assert.equal(C.canon({ b: 1, a: { d: 2, c: 3 } }), '{"a":{"c":3,"d":2},"b":1}');
});

/* ── the end of the event setup ── */
test('setup: the server refuses a client without the tick (428), accepts with it, and keeps a record with every field', async () => {
  const e = env();
  const no = await setup(e, TOK, null);
  assert.equal(no.status, 428); assert.equal((await no.json()).error, 'consent-required');
  assert.equal(hooks.filter(h => h.u === 'https://hook.test/events').length, 0, 'nothing was saved');
  assert.equal((await setup(e, TOK, { ...tick('setup'), ticked: false })).status, 428, 'an unticked box');
  assert.equal((await setup(e, TOK, { ...tick('setup'), sentence: 'משהו אחר' })).status, 428, 'a sentence that is not ours');
  assert.equal((await setup(e, TOK, tick('board'))).status, 428, 'the board sentence is not the setup one');
  await C.noteList(e, TOK, [{ name: 'משפחת לוי', phone: '050-1234567', party: 2 }, { name: 'רון', phone: '0527654321', party: 1 }], { file: 'list.xlsx' });
  const yes = await setup(e, TOK, tick('setup'));
  assert.equal(yes.status, 200);
  const [r] = await chainOf(e, TOK);
  assert.equal(r.kind, 'setup'); assert.equal(r.ticked, true); assert.equal(r.token, TOK);
  assert.deepEqual(r.client, { name: 'דנה כהן', phone: '972521234567' });
  assert.equal(r.actor.kind, 'client'); assert.equal(r.actor.via, 'link'); assert.match(r.actor.label, /הלקוח/);
  assert.match(r.at, /^\d{4}-\d\d-\d\dT/); assert.match(r.at_il, /^\d\d\/\d\d\/\d{4} \d\d:\d\d:\d\d$/); assert.equal(r.tz, 'Asia/Jerusalem'); assert.ok(Math.abs(r.ts - Date.now()) < 5000, 'server time');
  assert.equal(r.where.ip, '9.9.9.9'); assert.equal(r.where.country, 'IL'); assert.match(r.where.ua, /iPhone/); assert.equal(r.where.lang, 'he'); assert.equal(r.where.screen, '390x844@3');
  assert.match(r.where.page, /upload\.html\?t=…/, 'the page address without the event token');
  assert.deepEqual(r.terms, { hash: TERMS.hash, updated: TERMS.updated, archive: 'terms/' + TERMS.hash + '.html', governing: true, current: true });
  assert.deepEqual(r.sentence, { text: 'קראתי את תנאי השימוש ואני מסכים/ה להם', lang: 'he', shown: 'קראתי את תנאי השימוש ואני מסכים/ה להם' });
  assert.equal(r.how.source, 'browser'); for (const k of ['terms_opened_at', 'terms_end_at', 'ticked_at', 'continue_at']) assert.match(r.how[k], /^\d{4}-/, k); assert.equal(r.how.terms_opens, 1);
  assert.equal(r.list.rows, 2); assert.match(r.list.hash, /^[0-9a-f]{64}$/); assert.equal(r.list.file, 'list.xlsx'); assert.ok(!JSON.stringify(r).includes('לוי'), 'no guest name in the record');
  assert.match(r.details.hash, /^[0-9a-f]{64}$/); assert.equal(r.details.fields.venue_city, 'חיפה');
  assert.equal(r.prev, ''); assert.match(r.hash, /^[0-9a-f]{64}$/); assert.equal((await C.verifyChain([r])).ok, true);
  /* R2 holds the same record, and the audit stream a line */
  assert.equal(JSON.parse(e.AUDIT_R2.m.get(`consent/${TOK}/${r.id}.json`).v).hash, r.hash);
  assert.ok([...e.RATE.m.keys()].some(k => k.startsWith('stream:') || k.startsWith('aud:') || k.startsWith('audit')), 'a line in the audit stream');
  assert.equal(e.RATE.m.get('consent:' + TOK + ':' + r.id) && JSON.parse(e.RATE.m.get('consent:' + TOK + ':' + r.id)).id, r.id);
  /* a client who accepted edits the settings later: not asked again */
  assert.equal((await setup(e, TOK, null)).status, 200);
  assert.equal((await chainOf(e, TOK)).length, 1);
});

test('setup in another language: the record holds the sentence in that language', async () => {
  const e = env();
  assert.equal((await setup(e, TOK, tick('setup', 'en', { lang: 'he' }))).status, 200);
  const [r] = await chainOf(e, TOK);
  assert.deepEqual(r.sentence, { text: 'I have read the Terms of Use and I agree to them', lang: 'en', shown: 'I have read the Terms of Use and I agree to them' });
  assert.equal(r.where.lang, 'en', 'the language is the one of the sentence shown, not the one claimed');
});

test('the team finishes a client\'s setup without a tick and can not tick for them: no record, the event waits for its client', async () => {
  const e = env();
  const r = await setup(e, TOK, tick('setup'), { 'x-ishur-staff': US });
  assert.equal(r.status, 200, 'the team saves');
  assert.equal((await chainOf(e, TOK)).length, 0, 'the tick the team sent made no record');
  assert.equal(e.RATE.m.has('consentok:' + TOK), false);
  assert.equal(JSON.parse(e.RATE.m.get('consentst:' + TOK)).setup_by, 'staff');
  const acc = await post(e, '/api/consent', { action: 'accept', token: TOK, consent: tick('board') }, { 'x-ishur-staff': US });
  assert.equal(acc.status, 403); assert.equal((await acc.json()).error, 'staff-cannot-accept');
  assert.equal((await chainOf(e, TOK)).length, 0);
  const st = await (await post(e, '/api/consent', { action: 'state', token: TOK }, { 'x-ishur-staff': US })).json();
  assert.equal(st.staff, true); assert.equal(st.need_board, false, 'the team is never asked');
  const proof = await (await post(e, '/api/consent-proof', { admin_key: 'k', token: TOK })).json();
  assert.equal(proof.label, 'ממתין לאישור הלקוח'); assert.equal(proof.status, 'pending'); assert.equal(proof.state.setup_by, 'staff');
  /* the client's own entry: asked on the board, and the client's setup save still needs a tick */
  const cs = await (await post(e, '/api/consent', { action: 'state', token: TOK })).json();
  assert.equal(cs.need_board, true); assert.equal(cs.reason, 'pending'); assert.equal(cs.staff, false);
});

/* ── the board ── */
test('board: a client with no acceptance gets 428 from the board data and its changes; the team and an admin key do not; after the tick it opens', async () => {
  const e = env();
  const s0 = await statusOf(e, TOK);
  assert.equal(s0.status, 428); const j0 = await s0.json(); assert.equal(j0.error, 'consent-required'); assert.ok(!('guests' in j0));
  for (const p of ['/api/guest-add', '/api/guest-edit', '/api/send-date', '/api/event-change', '/api/preview-messages']) assert.equal((await post(e, p, { token: TOK, name: 'x' })).status, 428, p);
  assert.equal((await post(e, '/api/status', { token: TOK, view: 'upload' })).status, 200, 'the setup wizard\'s own view is not the board');
  assert.equal((await statusOf(e, TOK, { 'x-ishur-staff': US })).status, 200, 'the team sees the board');
  assert.equal((await post(e, '/api/status', { token: TOK, admin_key: 'k' })).status, 200, 'the admin screens too');
  assert.equal((await post(e, '/api/status', { token: TOK, app: 1 })).status, 200, 'an app build from before the sheet is not locked out');
  assert.equal((await post(e, '/api/status?cg=1', { token: TOK, app: 1 })).status, 428, 'an app build with the sheet is held to the rule');
  assert.equal((await post(e, '/api/consent', { action: 'accept', token: TOK, consent: tick('setup') })).status, 428, 'the setup sentence is not the board one');
  assert.equal((await post(e, '/api/consent', { action: 'accept', token: TOK, consent: { ...tick('board'), ticked: false } })).status, 428);
  const acc = await post(e, '/api/consent', { action: 'accept', token: TOK, consent: tick('board', 'ru', { page: 'https://ishur.io/dashboard.html?t=' + TOK }) });
  assert.equal(acc.status, 200); assert.equal((await acc.json()).need_board, false);
  assert.equal((await statusOf(e, TOK)).status, 200);
  const [r] = await chainOf(e, TOK);
  assert.equal(r.kind, 'board'); assert.equal(r.sentence.lang, 'ru'); assert.equal(r.sentence.text, TEXT.ru.b.join('')); assert.equal(r.where.via, 'sheet'); assert.equal(r.terms.hash, TERMS.hash); assert.equal(r.where.ip, '9.9.9.9');
  assert.equal((await post(e, '/api/consent', { action: 'accept', token: TOK, consent: tick('board') })).status, 200, 'a second tick is not needed');
  assert.equal((await chainOf(e, TOK)).length, 1, 'and makes no second record');
  assert.equal((await statusOf(e, TOK2)).status, 428, 'another event of the same client is its own');
  /* an id that is no event's key (a guest's public id): the gate keeps out of it, the route answers for itself */
  for (const p of ['/api/navlink', '/api/giftlinks', '/api/guest-add']) assert.notEqual((await post(e, p, { token: 'cccccccc-1111-4222-8333-444444444444' })).status, 428, p);
  /* the clients panel's summary read (view:'dashboard') is let through until that page sends the team session; a header a client makes up is not */
  assert.equal((await post(e, '/api/status', { token: TOK2, view: 'dashboard' })).status, 200);
  assert.equal((await statusOf(e, TOK2, { 'x-ishur-user': 'shalev@ishur.io' })).status, 428, 'x-ishur-user from outside is dropped by the sign-in gate');
});

test('a client signed in with phone + code: the record says so (a fingerprint of the session, never the session)', async () => {
  const e = env();
  const sess = await mintSession(e, '972521234567');
  assert.equal((await post(e, '/api/consent', { action: 'accept', token: TOK, board_session: sess, consent: tick('board') })).status, 200);
  const [r] = await chainOf(e, TOK);
  assert.equal(r.actor.via, 'pin'); assert.match(r.actor.session, /^[0-9a-f]{10}$/); assert.match(r.actor.label, /כניסה בקוד/);
  assert.ok(!JSON.stringify(r).includes(sess) && ![...e.AUDIT_R2.m.values()].some(x => x.v.includes(sess)), 'the session itself is nowhere in the record');
});

test('a client who ticked at the setup is not asked on the board; the first entry is kept once as "acceptance on file"', async () => {
  const e = env();
  await setup(e, TOK, tick('setup'));
  assert.equal((await statusOf(e, TOK)).status, 200);
  const st = await (await post(e, '/api/consent', { action: 'state', token: TOK, entry: 'board', page: 'https://ishur.io/dashboard.html?t=' + TOK, lang: 'he' })).json();
  assert.equal(st.need_board, false); assert.equal(st.need_setup, false);
  await post(e, '/api/consent', { action: 'state', token: TOK, entry: 'board' });
  const ch = await chainOf(e, TOK);
  assert.deepEqual(ch.map(r => r.kind), ['setup', 'board_entry'], 'one entry line, not two');
  assert.equal(ch[1].ticked, null); assert.equal(ch[1].on_file.id, ch[0].id); assert.equal(ch[1].prev, ch[0].hash); assert.equal(ch[1].where.ip, '9.9.9.9');
  assert.equal((await C.verifyChain(ch)).ok, true);
});

/* ── purchase ── */
test('purchase: the tick before the payment page is kept, and the payment ties it to the event with the payment reference', async () => {
  const e = env();
  const bad = await post(e, '/api/consent', { action: 'purchase', phone: '0521234567', consent: tick('setup') });
  assert.equal(bad.status, 403, 'the public purchase tick is stamped like the site forms');
  assert.equal((await post(e, '/api/consent', await stamped(e, { action: 'purchase', phone: '0521234567', consent: { ticked: false } }))).status, 400);
  const sent = 'קראתי ואני מסכימ/ה לתקנון ולתנאי השימוש *';
  const ok = await post(e, '/api/consent', await stamped(e, { action: 'purchase', phone: '0521234567', name: 'דנה כהן', email: 'd@x.co', consent: { ...tick('setup'), sentence: sent, page: 'https://ishur.io/' }, order: { plan: 'pro', guests: '300', occasion: 'wedding', ref: 'site:pro:300' } }));
  assert.equal(ok.status, 200); assert.equal((await ok.json()).ok, true);
  const [pre] = await chainOf(e, 'p972521234567');
  assert.equal(pre.kind, 'purchase_tick'); assert.equal(pre.sentence.text, sent); assert.equal(pre.sentence.known, true); assert.equal(pre.terms.hash, TERMS.hash); assert.equal(pre.order.plan, 'pro'); assert.equal(pre.where.ip, '9.9.9.9');
  assert.ok(e.AUDIT_R2.m.has(`consent/p972521234567/${pre.id}.json`));
  /* the payment arrives (the IPN calls this where the event token is made) */
  const rec = await C.linkPurchase(e, { token: TOK, phone: '972521234567', name: 'דנה כהן', ref: 'ASM-778899', sum: '379', desc: '300 רשומות פרמיום' });
  assert.equal(rec.kind, 'purchase'); assert.equal(rec.ticked, true);
  assert.deepEqual(rec.payment, { ref: 'ASM-778899', sum: 379, description: '300 רשומות פרמיום' });
  assert.equal(rec.ticked_record.hash, pre.hash); assert.equal(rec.ticked_record.id, pre.id); assert.equal(rec.sentence.text, sent); assert.equal(rec.where.ip, '9.9.9.9');
  assert.equal(await C.linkPurchase(e, { token: TOK, phone: '972521234567', ref: 'ASM-778899', sum: '379' }), null, 'a repeated payment notice adds nothing');
  assert.equal(JSON.parse(e.RATE.m.get('consentgov:' + TOK)).hash, TERMS.hash, 'the event is governed by the terms of its purchase');
  assert.equal((await statusOf(e, TOK)).status, 200, 'a client who ticked at purchase has an acceptance of their own: the board is open');
  assert.equal((await setup(e, TOK, null)).status, 428, 'the setup still asks for its own tick');
  const proof = await (await post(e, '/api/consent-proof', { admin_key: 'k', token: TOK })).json();
  assert.equal(proof.purchase, true); assert.equal(proof.chain_ok, true); assert.equal(proof.records[0].tick_verified, true); assert.equal(proof.records[0].payment.ref, 'ASM-778899');
});

test('through the real payment notice (/api/grow-ipn): the new event\'s chain starts with the purchase record carrying Grow\'s reference', async () => {
  const e = env({}, { GROW_KEY: 'gk', HOOK_GROW: 'https://hook.test/growin' });
  await post(e, '/api/consent', await stamped(e, { action: 'purchase', phone: '0501234567', name: 'רון לוי', consent: { ...tick('setup'), sentence: 'קראתי ואני מסכימ/ה לתקנון ולתנאי השימוש *' }, order: { plan: 'basic', guests: '100' } }));
  const r = await post(e, '/api/grow-ipn?k=gk', { paymentDesc: '100 רשומות בסיס', paymentSum: '99', asmachta: 'GROW-4411', payerPhone: '0501234567', fullName: 'רון לוי' });
  assert.equal(r.status, 200);
  const tok = e.RATE.m.get('grow:GROW-4411');
  assert.match(String(tok), /^[0-9a-f-]{36}$/, 'the payment made an event');
  const ch = await chainOf(e, tok);
  assert.equal(ch.length, 1); assert.equal(ch[0].kind, 'purchase'); assert.equal(ch[0].ticked, true); assert.equal(ch[0].payment.ref, 'GROW-4411'); assert.equal(ch[0].payment.sum, 99); assert.equal(ch[0].client.phone, '972501234567');
  assert.equal(JSON.parse(e.RATE.m.get('consentgov:' + tok)).from, 'purchase');
  /* one tick covers one payment: a second payment from the same phone (another event, e.g. a pay link from the team) has no tick of its own */
  await post(e, '/api/grow-ipn?k=gk', { paymentDesc: '100 רשומות בסיס', paymentSum: '99', asmachta: 'GROW-4412', payerPhone: '0501234567', fullName: 'רון לוי' });
  const tok2 = e.RATE.m.get('grow:GROW-4412'), ch2 = await chainOf(e, tok2);
  assert.notEqual(tok2, tok); assert.equal(ch2.length, 1); assert.equal(ch2[0].ticked, false, 'the first payment\'s tick is not reused');
  assert.equal((await statusOf(e, tok2)).status, 428, 'so that event\'s client is asked on the board');
});

test('a payment with no tick on record (a pay link sent by the team) is written as such, and the board asks the client', async () => {
  const e = env();
  const rec = await C.linkPurchase(e, { token: TOK, phone: '972521234567', name: 'דנה', ref: 'ASM-1', sum: '199' });
  assert.equal(rec.ticked, false); assert.match(rec.note, /לא נמצא סימון/); assert.equal(rec.payment.ref, 'ASM-1');
  assert.equal(e.RATE.m.has('consentok:' + TOK), false); assert.equal(e.RATE.m.has('consentgov:' + TOK), false);
  assert.equal((await statusOf(e, TOK)).status, 428);
  const proof = await (await post(e, '/api/consent-proof', { admin_key: 'k', token: TOK })).json();
  assert.equal(proof.purchase, false); assert.equal(proof.label, 'ממתין לאישור הלקוח');
});

test('order page (/api/promo-order) and the popup\'s server-made link (/api/quote-from-site): refused without the tick, recorded with it', async () => {
  const e = env({ 'promo:abcdefabcdef': JSON.stringify({ sum: 1990, tier: 300, plan: 'הכל כלול', hostess: 2, description: 'מבצע 1990' }) });
  assert.equal((await post(e, '/api/promo-order', { o: 'abcdefabcdef', name: 'דנה כהן', phone: '0521234567', occasion: 'חתונה' })).status, 400);
  const sent = 'קראתי ואני מאשר/ת את תנאי השימוש ומדיניות הפרטיות, כולל מדיניות הביטול.';
  const r = await post(e, '/api/promo-order', { o: 'abcdefabcdef', name: 'דנה כהן', phone: '0521234567', occasion: 'חתונה', consent: true, consent_info: { ...tick('setup'), sentence: sent } });
  assert.equal(r.status, 200); assert.equal((await r.json()).url, 'https://pay.grow.test/abc');
  const [pre] = await chainOf(e, 'p972521234567');
  assert.equal(pre.kind, 'purchase_tick'); assert.equal(pre.server_enforced, true); assert.equal(pre.sentence.text, sent); assert.match(pre.order.ref, /^promo:abcdefabcdef · https:\/\/pay\.grow\.test/);
  const q = await post(e, '/api/quote-from-site', await stamped(e, { plan: 'pro', records: 300, phone: '0527777777', name: 'רון לוי', occasion: 'wedding', design: true, consent_gate: 1 }));
  assert.equal(q.status, 400); assert.equal((await q.json()).error, 'no-consent');
});

/* ── terms versions ── */
test('the text of a terms version is kept in R2 the first time its hash is seen, and only then', async () => {
  const e = env();
  await setup(e, TOK, tick('setup')); await setup(e, TOK2, tick('setup')); await post(e, '/api/consent', { action: 'state', token: TOK, entry: 'board' });
  const key = 'terms/' + TERMS.hash + '.html';
  assert.equal(e.AUDIT_R2.puts.filter(k => k === key).length, 1);
  const html = e.AUDIT_R2.m.get(key).v;
  const kept = /<main id="terms-text">([\s\S]*)<\/main>/.exec(html)[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  assert.equal(await C.sha256Hex(kept), TERMS.hash, 'the kept text hashes to the version id');
  const pub = await worker.fetch(new Request('https://go.ishur.io/terms/v/' + TERMS.hash), e, ctx);
  assert.equal(pub.status, 200); assert.match(await pub.text(), /הגרסה שחלה על האירוע שלכם/);
  assert.equal((await worker.fetch(new Request('https://go.ishur.io/terms/v/' + 'f'.repeat(64)), e, ctx)).status, 404);
  const adm = await (await post(e, '/api/consent-proof', { admin_key: 'k', terms_hash: TERMS.hash })).json();
  assert.equal(adm.ok, true); assert.ok(adm.html.includes('terms-text'));
});

test('an event keeps the terms version of its purchase: later ticks accept that version, its link opens the kept copy, and a newer version asks nobody', async () => {
  const OLD = 'c'.repeat(64);
  const e = env({ ['consentgov:' + TOK]: JSON.stringify({ hash: OLD, updated: '01.10.2026', at: now(), from: 'purchase' }), ['consentok:' + TOK]: JSON.stringify({ hash: OLD, id: 'x-purchase', at: now(), kinds: ['purchase'] }) });
  await e.AUDIT_R2.put('terms/' + OLD + '.html', '<html><body><main id="terms-text">הנוסח הישן</main></body></html>');
  assert.equal((await statusOf(e, TOK)).status, 200, 'accepted an older version: the board stays open');
  const st = await (await post(e, '/api/consent', { action: 'state', token: TOK })).json();
  assert.equal(st.need_board, false); assert.equal(st.need_setup, true); assert.equal(st.mode, 'off');
  assert.deepEqual(st.terms, { hash: OLD, updated: '01.10.2026', current: false, url: 'https://go.ishur.io/terms/v/' + OLD });
  const page = await (await worker.fetch(new Request(st.terms.url), e, ctx)).text();
  assert.match(page, /הנוסח הישן/); assert.match(page, /הגרסה שחלה על האירוע שלכם/);
  assert.equal((await setup(e, TOK, tick('setup'))).status, 200);
  const [r] = await chainOf(e, TOK);
  assert.equal(r.terms.hash, OLD, 'the setup tick accepted the event\'s own version'); assert.equal(r.terms.current, false); assert.equal(r.terms.updated, '01.10.2026');
  const proof = await (await post(e, '/api/consent-proof', { admin_key: 'k', token: TOK })).json();
  assert.equal(proof.governing.hash, OLD); assert.equal(proof.governing.current, false); assert.equal(proof.governing.url, 'https://go.ishur.io/terms/v/' + OLD); assert.equal(proof.label, 'יש אישור תקנון');
  /* an event with no version yet: the current one becomes its version at the first tick */
  await setup(e, TOK2, tick('setup'));
  assert.equal(JSON.parse(e.RATE.m.get('consentgov:' + TOK2)).hash, TERMS.hash);
});

test('cfg:consent_on_change: off (default) asks nobody; notice offers the new version without blocking; block holds the board. A sheet shown and not accepted is kept, once an hour', async () => {
  const OLD = 'c'.repeat(64);
  const seed = { ['consentgov:' + TOK]: JSON.stringify({ hash: OLD, updated: '01.10.2026', at: now(), from: 'setup' }), ['consentok:' + TOK]: JSON.stringify({ hash: OLD, id: 'x-setup', at: now(), kinds: ['setup'] }) };
  const off = env(seed);
  assert.equal(await C.waiting(off, TOK), false); assert.equal((await (await post(off, '/api/consent', { action: 'state', token: TOK })).json()).need_board, false);
  const notice = env({ ...seed, 'cfg:consent_on_change': 'notice' });
  assert.equal((await statusOf(notice, TOK)).status, 200, 'notice does not block');
  const sn = await (await post(notice, '/api/consent', { action: 'state', token: TOK })).json();
  assert.equal(sn.need_board, true); assert.equal(sn.reason, 'changed'); assert.equal(sn.mode, 'notice'); assert.equal(sn.terms.hash, TERMS.hash, 'the new version is the one offered');
  await post(notice, '/api/consent', { action: 'shown', token: TOK, outcome: 'closed', shown_at: now(), closed_at: now(), consent: { sentence: C.sentenceOf('he', 'board'), lang: 'he' } });
  await post(notice, '/api/consent', { action: 'shown', token: TOK, outcome: 'closed', shown_at: now(), closed_at: now() });
  const ch = await chainOf(notice, TOK);
  assert.deepEqual(ch.map(r => r.kind), ['board_shown']); assert.equal(ch[0].accepted, false); assert.equal(ch[0].outcome, 'closed'); assert.equal(ch[0].mode, 'notice'); assert.match(ch[0].shown_at, /^\d{4}-/); assert.equal(ch[0].on_file.hash, OLD);
  assert.equal((await post(notice, '/api/consent', { action: 'accept', token: TOK, consent: tick('board') })).status, 200);
  const acc = (await chainOf(notice, TOK))[1];
  assert.equal(acc.kind, 'board'); assert.equal(acc.terms.hash, TERMS.hash); assert.equal(acc.previous.hash, OLD); assert.equal(acc.reason, 'changed');
  const block = env({ ...seed, 'cfg:consent_on_change': 'block' });
  assert.equal((await statusOf(block, TOK)).status, 428);
});

/* ── never locked out by our own fault ── */
test('a store that can not be read lets the board through; a tick that can not be saved opens the board on a one-day pass from the second try', async () => {
  const down = env({}, {}, { failGet: k => k.startsWith('consentok:') });
  assert.equal(await C.waiting(down, TOK), false);
  assert.equal((await statusOf(down, TOK)).status, 200);
  const e = env({}, {}, { failPut: k => k.startsWith('consent:') });
  const a1 = await post(e, '/api/consent', { action: 'accept', token: TOK, attempt: 1, consent: tick('board') });
  assert.equal(a1.status, 503); assert.equal((await a1.json()).retry, true);
  assert.equal((await statusOf(e, TOK)).status, 428);
  const a2 = await post(e, '/api/consent', { action: 'accept', token: TOK, attempt: 2, consent: tick('board') });
  assert.equal(a2.status, 200); assert.equal((await a2.json()).pass, true);
  assert.equal((await statusOf(e, TOK)).status, 200, 'the client is in');
  const proof = await (await post(e, '/api/consent-proof', { admin_key: 'k', token: TOK })).json();
  assert.equal(proof.status, 'pass'); assert.match(proof.label, /ממתין לאישור הלקוח/, 'and the team sees it still waits for a real record');
  assert.equal(await C.waiting(env({}, { CONSENT_GATE: 'off' }), TOK), false, 'the off switch');
});

/* ── the team's proof ── */
test('proof route: admin only; every record verified against the chain and its R2 copy; tampering shows; the proof page is one file', async () => {
  const e = env();
  await post(e, '/api/consent', await stamped(e, { action: 'purchase', phone: '0521234567', name: 'דנה כהן', consent: { ...tick('setup'), sentence: 'קראתי ואני מסכימ/ה לתקנון ולתנאי השימוש *' } }));
  await C.linkPurchase(e, { token: TOK, phone: '972521234567', name: 'דנה כהן', ref: 'ASM-5', sum: '379', desc: 'חבילה' });
  await setup(e, TOK, tick('setup'));
  assert.equal((await post(e, '/api/consent-proof', { admin_key: 'nope', token: TOK })).status, 403);
  assert.equal((await post(e, '/api/consent-proof', { token: TOK })).status, 403);
  /* the way the team's pages really sign in: the Google session as the key */
  const viaSession = await post(e, '/api/consent-proof', { admin_key: US, token: TOK });
  assert.equal(viaSession.status, 200); assert.equal((await viaSession.json()).records.length, 2);
  assert.equal((await post(e, '/api/consent-proof', { admin_key: 'us.' + 'f'.repeat(64), token: TOK })).status, 403, 'a session that does not exist');
  const p = await (await post(e, '/api/consent-proof', { admin_key: 'k', token: TOK })).json();
  assert.equal(p.ok, true); assert.deepEqual(p.records.map(r => r.kind), ['purchase', 'setup']); assert.equal(p.chain_ok, true);
  assert.ok(p.records.every(r => r.verified && r.r2 && r.r2_match)); assert.equal(p.purchase, true); assert.equal(p.setup, true); assert.equal(p.board, false);
  assert.equal(p.label, 'יש אישור תקנון'); assert.deepEqual(p.client, { name: 'דנה כהן', phone: '972521234567' });
  const h = await (await post(e, '/api/consent-proof', { admin_key: 'k', token: TOK, format: 'html' })).json();
  assert.match(h.filename, /^ishur-consent-aaaaaaaa\.html$/);
  for (const s of ['אסמכתא: אישורי תקנון', 'דנה כהן', '9.9.9.9', 'קראתי את תנאי השימוש ואני מסכים/ה להם', TERMS.hash, 'ASM-5', 'שרשרת החתימות: <span class="ok">תקינה ✓', p.records[1].hash, 'terms/' + TERMS.hash + '.html']) assert.ok(h.html.includes(s), 'the proof page shows ' + s);
  assert.ok(!/<script|<link|src="http/.test(h.html), 'nothing is loaded from outside');
  /* somebody edits a record in the store */
  const key = 'consent:' + TOK + ':' + p.records[1].id, was = JSON.parse(e.RATE.m.get(key));
  e.RATE.m.set(key, JSON.stringify({ ...was, where: { ...was.where, ip: '1.1.1.1' } }));
  const t = await (await post(e, '/api/consent-proof', { admin_key: 'k', token: TOK })).json();
  assert.equal(t.chain_ok, false); assert.equal(t.records[1].verified, false); assert.equal(t.records[1].r2_match, true, 'the R2 copy still holds the original');
  assert.ok((await (await post(e, '/api/consent-proof', { admin_key: 'k', token: TOK, format: 'html' })).json()).html.includes('שבורה ✗'));
  /* somebody removes one */
  e.RATE.m.set(key, JSON.stringify(was)); e.RATE.m.delete('consent:' + TOK + ':' + p.records[0].id);
  assert.equal((await (await post(e, '/api/consent-proof', { admin_key: 'k', token: TOK })).json()).chain_ok, false);
});

test('nothing here expires, and no client-facing text says something is missing', async () => {
  const src = readFileSync(new URL('../consent.js', import.meta.url), 'utf8');
  const ttl = src.split('\n').filter(l => /expirationTtl/.test(l));
  assert.ok(ttl.every(l => /consentshown:|pass: true/.test(l)), 'only the hourly "shown" marker and the one-day pass carry a TTL:\n' + ttl.join('\n'));
  for (const l of Object.keys(TEXT)) assert.ok(!/חסר/.test(JSON.stringify(TEXT[l])), l);
  assert.ok(!/חסר אישור/.test(src));
});
