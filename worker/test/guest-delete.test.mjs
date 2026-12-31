// node --test worker/test/guest-delete.test.mjs — a client takes a guest off the list (guest-delete.js, Richard 30/12/2026):
// "שלקוח יוכל למחוק רשומה... ולשמור שהוא מחק: לתעד, שלא יבואו ויגידו 'מחקתם לנו'... ושיהיה 'מחוקים' כדי שיוכלו לשחזר".
// The delete is a mark on the row, never an erase. Every send path is run AFTER the delete (and after its job was
// queued) against the real code: nothing may reach the deleted guest, the live guest beside him still gets his message.
// Fake KV, fake sheet, fake Meta / Retell / Telnyx. Nothing here reaches a network. Fake names and phones only.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker, { CHANGE_ROUTES, sendTableFollowup, sendConfirmedReminder, _runDailyEngine, _resendInvitation, _drainPartyNudges, _runShirDispatch, _drainCallRounds } from '../index.js';
import { handleGuestDelete, lateAnswer, findDeletedByPhone, usedDeleted, deletedRows, deletedCount, parseMark, markOf, rowContacted, uaFamily, guestDeleteOn, readDel } from '../guest-delete.js';
import { withAccepted } from '../consent.js';
import { findGuestByPhone } from '../whatsapp.js';
import { buildDashboard } from '../dashboard.js';
import { guestsOf, resolveRecipients, handleBoardSend, runBoardSends } from '../board-send.js';
import { recipients as clarifyRecipients } from '../clarify.js';
import { invitedGuests } from '../guest-notice.js';
import { smsFallbackTick } from '../sms-fallback.js';
import { confirmHostOnlyGuests } from '../hostonly.js';
import { describe as teamDescribe, describedPath } from '../team-log.js';
import { CHANGE_IF } from '../client-file.js';
import { shabbatHold, _runShirCallbacks } from '../index.js';
import { parentGuests } from '../subevent.js';
import { handleBtnMap } from '../btn-map.js';

const TOK = 'aaaaaaaa-1111-4222-8333-444444444444', TOK2 = 'bbbbbbbb-1111-4222-8333-444444444444';
const T8 = 'aaaaaaaa';
const P = n => '97250000' + String(1000 + n);
const local = n => '0' + P(n).slice(3);
const NOW = Date.parse('2026-12-15T09:00:00Z');   /* a Tuesday, 11:00 in Israel */
const ilDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(d);
const plus = n => ilDay(new Date(Date.now() + n * 86400e3));
const J = JSON.stringify;

function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, { v: String(v) }]));
  return { m, peek: k => (m.has(k) ? m.get(k).v : null), keys: p => [...m.keys()].filter(k => k.startsWith(p)),
    get: async (k, type) => { if (!m.has(k)) return null; const v = m.get(k).v; return type === 'json' ? JSON.parse(v) : v; },
    put: async (k, v, o = {}) => { m.set(k, { v: String(v), meta: o.metadata }); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '', limit = 1000 } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().slice(0, limit).map(name => ({ name, metadata: m.get(name).meta })), list_complete: true }),
    getWithMetadata: async k => ({ value: m.has(k) ? m.get(k).v : null, metadata: null }) };
}
const evRow = (o = {}) => { const r = Array(50).fill(''); r[1] = o.tok || TOK; r[2] = 'לקוח בדיקה'; r[3] = '0509999999'; r[5] = 'חתונה'; r[6] = o.date || plus(20); r[7] = 'כן'; r[27] = ''; r[31] = 'הכל כלול'; r[32] = o.tier || '50'; r[34] = 'דנה ויואב בדיקה'; r[36] = '19:30'; r[37] = 'חיפה'; r[38] = 'אולם בדיקה'; r[39] = o.w1 || ''; r[43] = 'כן'; return r; };
const gRow = (n, o = {}) => { const r = Array(31).fill(''); r[2] = `G-${(o.tok || TOK).slice(0, 8)}-${n}`; r[3] = o.name || 'אורח בדיקה ' + n; r[4] = local(n); r[5] = '2'; r[8] = o.w1 || ''; r[13] = o.party || ''; r[15] = o.rsvp || ''; r[21] = o.call || ''; r[28] = o.tok || TOK; r[29] = o.tries || ''; r[30] = o.table || ''; return r; };
const gid = n => `G-${T8}-${n}`;

/* ── the world: one mutable sheet, the real Worker around it ───────────────── */
let snapshot, sent, calls, sheetWrites, sms, realFetch, pending, clock;
const colIdx = L => [...L].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
function applyBatch(data) {
  let n = 0;
  for (const d of data || []) { const m = /^אורחים!([A-Z]+)(\d+)$/.exec(d.range); if (!m) continue; const row = snapshot.guests.values[Number(m[2]) - 2]; if (!row) continue; row[colIdx(m[1])] = d.values[0][0]; n++; }
  return n;
}
beforeEach(t => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW }); clock = t.mock.timers;
  sent = []; calls = []; sheetWrites = []; sms = []; pending = [];
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url), json = (o, status = 200) => new Response(J(o), { status, headers: { 'Content-Type': 'application/json' } });
    if (u === 'https://hook.test/status') return json(snapshot);
    if (u === 'https://hook.test/brain') { const b = JSON.parse(init.body); if (/batchUpdate/.test(b.url)) { clock.tick(1000);   /* a write is never in the same millisecond as the read before it (the snapshot cache orders its patches by time) */
      return json({ totalUpdatedCells: applyBatch(JSON.parse(b.payload).data) }); } return json({}); }
    if (u === 'https://hook.test/events') { const b = JSON.parse(init.body); sheetWrites.push(b); if (b.event_type === 'call_result' && b.rsvp) { const r = snapshot.guests.values.find(g => g[2] === b.guest_id); if (r) r[15] = b.rsvp; } return json({}); }
    const m = u.match(/graph\.facebook\.com\/v\d+\.\d+\/([^/?]+)\/messages$/);
    if (m && init.method === 'POST') { const body = JSON.parse(init.body); sent.push(body); return json({ messages: [{ id: 'wamid.T' + sent.length }] }); }
    if (/message_templates/.test(u)) { const name = decodeURIComponent((u.match(/name=([^&]+)/) || [])[1] || ''); return json({ data: [{ name, status: 'APPROVED', category: 'UTILITY', components: [{ type: 'BODY', text: 'שלום {{1}} {{2}} {{3}} {{4}} {{5}} {{6}}' }] }] }); }
    if (/retellai\.com/.test(u)) { let b = {}; try { b = JSON.parse(init.body); } catch {} calls.push({ u, b }); return json({ call_id: 'c' + calls.length, call_status: 'registered' }); }
    if (/telnyx/.test(u)) { sms.push(JSON.parse(init.body)); return json({ data: { id: 's' + sms.length } }); }
    return json({});
  };
});
afterEach(t => { globalThis.fetch = realFetch; t.mock.timers.reset(); });

const US = 'us.' + 'a'.repeat(64);
const env0 = (store = {}, extra = {}) => ({ ADMIN_KEY: 'k', APP_KEY: 'app', GUEST_DELETE: 'on', WA_PHONE_ID_GUESTS: 'A', WA_TOKEN_GUESTS: 't', WA_TOKEN: 'tc', WA_PHONE_ID: 'C', WA_VERIFY: 'v',
  HOOK_STATUS: 'https://hook.test/status', HOOK_EVENTS: 'https://hook.test/events', BRAIN_HOOK: 'https://hook.test/brain', ...extra,
  RATE: kv(withAccepted({ ['token:' + TOK]: J({ phone: '972509999999', name: 'לקוח בדיקה', clientId: 'c1' }), ['token:' + TOK2]: J({ phone: '972509999998', name: 'לקוח אחר בדיקה', clientId: 'c2' }),
    ['usess:' + 'a'.repeat(64)]: J({ email: 'shalev@ishur.io', at: new Date(NOW).toISOString() }), 'user:shalev@ishur.io': J({ email: 'shalev@ishur.io', name: 'שלו', pages: 'all', active: true }), ...store })) });
const ctx = { waitUntil: p => { pending.push(Promise.resolve(p).catch(() => {})); }, passThroughOnException: () => {} };
const settle = async () => { while (pending.length) await pending.shift(); };
const HDR = { 'Content-Type': 'application/json', 'CF-Connecting-IP': '9.9.9.9', 'CF-IPCountry': 'IL', 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1', Referer: 'https://ishur.io/dashboard.html?t=' + TOK };
async function post(env, path, body, headers = {}) {
  const r = await worker.fetch(new Request('https://go.ishur.io' + path, { method: 'POST', headers: { ...HDR, ...headers }, body: J(body) }), env, ctx);
  await settle();
  let j = null; try { j = await r.json(); } catch {}
  return { status: r.status, j };
}
const del = (env, n, extra = {}, headers) => post(env, '/api/guest-delete', { token: TOK, action: 'delete', guest_id: gid(n), ...extra }, headers);
const restore = (env, n, extra = {}, headers) => post(env, '/api/guest-delete', { token: TOK, action: 'restore', guest_id: gid(n), ...extra }, headers);
const rowOf = n => snapshot.guests.values.find(r => r[2] === gid(n));
const toPhone = n => sent.filter(s => s.to === P(n));
function world(guests, evs) { snapshot = { events: { values: evs || [evRow(), evRow({ tok: TOK2 })] }, guests: { values: guests }, leads: { values: [] } }; }

/* ── 1. the mark ───────────────────────────────────────────────────────────── */
test('pure: the mark, its two forms, and what counts as "we already wrote to this guest"', () => {
  assert.equal(markOf(TOK, false), 'removed-del:aaaaaaaa'); assert.equal(markOf(TOK, true), 'removed-del:aaaaaaaa:used');
  assert.deepEqual(parseMark('removed-del:aaaaaaaa'), { tok8: T8, used: false }); assert.deepEqual(parseMark('removed-del:aaaaaaaa:used'), { tok8: T8, used: true });
  for (const v of ['', TOK, 'removed-req:aaaaaaaa', 'removed-dup:aaaaaaaa', 'removed-del:', 'removed-del:zz']) assert.equal(parseMark(v), null, v);
  assert.equal(rowContacted(gRow(1)), false); assert.equal(rowContacted(gRow(1, { w1: '2026-12-01' })), true); assert.equal(rowContacted(gRow(1, { rsvp: 'מגיע' })), true); assert.equal(rowContacted(gRow(1, { tries: '1' })), true);
  assert.equal(uaFamily(HDR['User-Agent']), 'Safari / iOS'); assert.equal(uaFamily('Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36'), 'Chrome / Windows'); assert.equal(uaFamily(''), 'לא ידוע');
  assert.equal(guestDeleteOn({ GUEST_DELETE: 'on' }), true); for (const v of [undefined, '', 'off', '0', 'true']) assert.equal(guestDeleteOn({ GUEST_DELETE: v }), false, String(v));
});

test('real Worker: a client deletes a guest → the row stays in the sheet with a mark, the call status is cleared, who + where + ip are kept, the change log and the audit chain have the line', async () => {
  world([gRow(1), gRow(2, { rsvp: 'מגיע', party: '3', table: '7', call: 'נדרשת שיחה' }), gRow(3, { tok: TOK2 })]);
  const env = env0();
  const dry = await del(env, 2, { dry: true });
  assert.deepEqual([dry.j.ok, dry.j.dry, dry.j.would, dry.j.used], [true, true, 1, 1], J(dry.j));
  assert.equal(rowOf(2)[28], TOK, 'a dry run writes nothing'); assert.equal(env.RATE.keys('chg:').length, 0, 'and is not a change');
  const r = await del(env, 2);
  assert.equal(r.status, 200); assert.equal(r.j.ok, true); assert.equal(r.j.changed, true); assert.equal(r.j.n, 1); assert.deepEqual(r.j.deleted, [{ id: gid(2), name: 'אורח בדיקה 2', used: true }]);
  assert.equal(snapshot.guests.values.length, 3, 'no row was erased');
  const row = rowOf(2);
  assert.equal(row[28], 'removed-del:aaaaaaaa:used'); assert.equal(row[21], '', 'no call is waiting for this guest');
  assert.deepEqual([row[3], row[15], row[13], row[30]], ['אורח בדיקה 2', 'מגיע', '3', '7'], 'the name, the answer, the count and the table are untouched');
  const rec = JSON.parse(env.RATE.peek(`gdel:${TOK}:${gid(2)}`));
  assert.equal(rec.by, 'client'); assert.equal(rec.where, 'board'); assert.equal(rec.ip, '9.9.9.9'); assert.equal(rec.country, 'IL'); assert.equal(rec.ua, 'Safari / iOS'); assert.equal(rec.page, '/dashboard.html');
  assert.equal(rec.call_status, 'נדרשת שיחה'); assert.equal(rec.used, true); assert.match(rec.at, /^2026-12-15T09:00/); assert.match(rec.actor, /הלקוח/);
  /* the trail: the hash-chained client record of the request, the journal line with the outcome, the change log */
  const audits = env.RATE.keys('audit:' + TOK + ':').map(k => JSON.parse(env.RATE.peek(k)));
  const a = audits.find(x => x.path === '/api/guest-delete' && /^מוזמן ברשימה/.test(x.what));
  assert.ok(a, 'audit record of the request'); assert.equal(a.ip, '9.9.9.9'); assert.equal(a.actor_kind, 'client'); assert.match(a.what, /מחיקה/); assert.ok(a.hash && a.hash.length === 64);
  assert.ok(audits.some(x => /^בדיקה לפני מחיקת מוזמן \(לא נמחק דבר\)/.test(x.what)), 'the dry run is recorded as a check, not as a delete');
  const ev = env.RATE.keys('evlog:').map(k => JSON.parse(env.RATE.peek(k))).find(x => x.action === 'הלקוח מחק מוזמן מהרשימה');
  assert.ok(ev, 'journal line'); assert.match(ev.detail, /אורח בדיקה 2/); assert.match(ev.detail, /IP 9\.9\.9\.9/); assert.match(ev.detail, /לוח הלקוח/); assert.match(ev.detail, /Safari \/ iOS/); assert.equal(ev.review, true);
  const chg = env.RATE.keys('chg:').map(k => JSON.parse(env.RATE.peek(k)));
  assert.equal(chg.length, 1, 'CHANGE_ROUTES fired once, through the real wrapper: ' + J(chg).slice(0, 300));
  assert.match(chg[0].summary_he, /מוזמן נמחק מהרשימה · אירוע aaaaaaaa · אורח בדיקה 2 · בידי הלקוח/); assert.equal(chg[0].details.ip, '9.9.9.9'); assert.equal(chg[0].details.route, '/api/guest-delete'); assert.deepEqual(chg[0].details.ids, [gid(2)]);
  /* a second press changes nothing and is not a second change */
  const again = await del(env, 2);
  assert.equal(again.j.changed, false); assert.deepEqual(again.j.skipped, [{ id: gid(2), why: 'already' }]); assert.equal(env.RATE.keys('chg:').length, 1);
  /* never another event's guest, never an unknown event */
  assert.equal((await del(env, 3)).status, 404); assert.equal(snapshot.guests.values[2][28], TOK2);
  assert.equal((await post(env, '/api/guest-delete', { token: 'cccccccc-1111-4222-8333-444444444444', action: 'delete', guest_id: gid(1) })).status, 404);
  assert.equal((await post(env, '/api/guest-delete', { token: TOK, action: 'wipe', guest_id: gid(1) })).status, 400);
});

test('CHANGE_ROUTES + the lists that name board changes: the entry fires on the body alone and only the real answer vetoes', () => {
  const spec = CHANGE_ROUTES['/api/guest-delete'];
  assert.equal(spec.when({ action: 'delete' }, {}), true, 'the wrapper asks first with an empty answer');
  assert.equal(spec.when({ action: 'restore' }, { changed: true }), true); assert.equal(spec.when({ action: 'delete' }, { changed: false }), false);
  assert.equal(spec.when({ action: 'list' }, {}), false); assert.equal(spec.when({ action: 'delete', dry: true }, {}), false);
  assert.equal(describedPath('/api/guest-delete'), true);
  assert.match(teamDescribe('/api/guest-delete', { action: 'delete' }, { ok: true, changed: true, deleted: [{ id: 'g', name: 'דנה בדיקה' }] }, {}), /מחיקת מוזמן מהרשימה: דנה בדיקה/);
  assert.match(teamDescribe('/api/guest-delete', { action: 'restore' }, { ok: true, changed: true, restored: [{ id: 'g', name: 'דנה בדיקה' }] }, {}), /שחזור מוזמן שנמחק: דנה בדיקה/);
  assert.equal(teamDescribe('/api/guest-delete', { action: 'list' }, { ok: true }, {}), '');
  assert.equal(CHANGE_IF['/api/guest-delete']({ action: 'delete' }), true); assert.equal(CHANGE_IF['/api/guest-delete']({ action: 'list' }), false); assert.equal(CHANGE_IF['/api/guest-delete']({ action: 'delete', dry: true }), false);
});

test('the switch: GUEST_DELETE off or missing → no delete, nothing written, no change; a guest deleted earlier stays out and can still be listed and restored', async () => {
  world([gRow(1), gRow(2)]);
  for (const v of ['off', undefined]) {
    const env = env0({}, { GUEST_DELETE: v });
    const r = await del(env, 1);
    assert.deepEqual([r.status, r.j.ok, r.j.error, r.j.changed], [200, false, 'off', false]); assert.equal(rowOf(1)[28], TOK); assert.equal(env.RATE.keys('gdel:').length, 0); assert.equal(env.RATE.keys('chg:').length, 0);
  }
  const on = env0(); await del(on, 1);
  const off = env0({}, { GUEST_DELETE: 'off' });
  const l = await post(off, '/api/guest-delete', { token: TOK, action: 'list' });
  assert.equal(l.j.on, false); assert.equal(l.j.n, 1);
  assert.deepEqual(guestsOf(snapshot.guests.values, TOK).map(g => g.gid), [gid(2)], 'the exclusion does not depend on the switch');
  const back = await restore(off, 1);
  assert.equal(back.j.changed, true); assert.equal(rowOf(1)[28], TOK);
});

/* ── 2. who did it ─────────────────────────────────────────────────────────── */
test('the team deletes and restores too: recorded as the team; the client\'s list says only "you" or "the team", never a name, an address or a device', async () => {
  world([gRow(1), gRow(2)]);
  const env = env0();
  const r = await del(env, 1, {}, { 'x-ishur-staff': US });
  assert.equal(r.j.by, 'staff');
  const rec = JSON.parse(env.RATE.peek(`gdel:${TOK}:${gid(1)}`));
  assert.equal(rec.by, 'staff'); assert.match(rec.actor, /^צוות: /); assert.equal(rec.staff, 'shalev@ishur.io');
  assert.match(env.RATE.keys('chg:').map(k => JSON.parse(env.RATE.peek(k)))[0].summary_he, /בידי הצוות/);
  assert.ok(env.RATE.keys('evlog:').map(k => JSON.parse(env.RATE.peek(k))).some(x => x.action === 'הצוות מחק מוזמן מהרשימה'));
  await del(env, 2);
  const l = await post(env, '/api/guest-delete', { token: TOK, action: 'list' });
  assert.equal(l.j.n, 2);
  const by = Object.fromEntries(l.j.deleted.map(x => [x.id, x.by]));
  assert.deepEqual(by, { [gid(1)]: 'team', [gid(2)]: 'you' });
  const txt = J(l.j);
  for (const leak of ['shalev', 'שלו', '9.9.9.9', 'Safari', 'iOS', 'actor', '"ip"']) assert.ok(!txt.includes(leak), 'the list leaks ' + leak);
  assert.deepEqual(Object.keys(l.j.deleted[0]).sort(), ['at', 'by', 'id', 'late', 'late_at', 'name', 'seats', 'used']);
  /* an admin key is the team as well */
  const back = await restore(env, 2, { admin_key: 'k' });
  assert.equal(back.j.by, 'staff'); assert.equal(JSON.parse(env.RATE.peek(`gdel:${TOK}:${gid(2)}`)).restored.by, 'staff');
});

/* ── 3. nothing is sent, on any path, after the delete ─────────────────────── */
test('the daily engine after a delete: the invitation wave, the day-before, the event-day table message and the thank-you all skip the deleted guest and still reach the live one', async () => {
  const E = { wave: '44444444-4444-4444-8444-444444444444', tom: '66666666-6666-4666-8666-666666666666', today: '11111111-1111-4111-8111-111111111111', yest: '22222222-2222-4222-8222-222222222222' };
  const g = (tok, n, o = {}) => { const r = gRow(n, { ...o, tok }); return r; };
  world([
    g(E.wave, 1), g(E.wave, 2),
    g(E.tom, 3, { rsvp: 'מגיע' }), g(E.tom, 4, { rsvp: 'מגיע' }),
    g(E.today, 5, { rsvp: 'מגיע', table: '7' }), g(E.today, 6, { rsvp: 'מגיע', table: '8' }),
    g(E.yest, 7, { rsvp: 'מגיע' }), g(E.yest, 8, { rsvp: 'מגיע' }),
  ], [evRow({ tok: E.wave, date: plus(10), w1: ilDay() }), evRow({ tok: E.tom, date: plus(1) }), evRow({ tok: E.today, date: ilDay() }), evRow({ tok: E.yest, date: plus(-1) })]);
  const store = { [`wave:${E.today}:1`]: ilDay(), [`wave:${E.tom}:1`]: ilDay(), [`wave:${E.yest}:1`]: ilDay() };
  for (const t of Object.values(E)) store['token:' + t] = J({ phone: '972509999999', name: 'לקוח בדיקה' });
  const env = env0(store);
  /* the jobs exist (the wave's day is today, the event days are set); THEN the client deletes one guest of each event */
  for (const [tok, n] of [[E.wave, 2], [E.tom, 4], [E.today, 6], [E.yest, 8]]) {
    const r = await post(env, '/api/guest-delete', { token: tok, action: 'delete', guest_id: `G-${tok.slice(0, 8)}-${n}` });
    assert.equal(r.j.changed, true, J(r.j));
  }
  sent = [];
  const res = await _runDailyEngine(env, false, null, { force: true });
  assert.equal(res.ok, true, J(res).slice(0, 300));
  const tmpl = n => toPhone(n).filter(s => s.type === 'template').map(s => s.template.name);
  for (const live of [1, 3, 5, 7]) assert.ok(tmpl(live).length >= 1, `the live guest ${live} got his message (${sent.length} sends: ${sent.map(s => s.to.slice(-1) + ':' + (s.template && s.template.name)).join(', ')})`);
  for (const gone of [2, 4, 6, 8]) assert.deepEqual(toPhone(gone), [], `the deleted guest ${gone} got nothing`);
});

test('single-guest sends and nudges queued BEFORE the delete: table follow-up, confirmed reminder, "send again", the "כמה תהיו?" reminder', async () => {
  world([gRow(1, { rsvp: 'מגיע', table: '4', w1: '2026-12-10' }), gRow(2, { rsvp: 'מגיע', table: '5', w1: '2026-12-10' })]);
  const env = env0({ [`wsent:${TOK}:1:${P(1)}`]: '1', [`wsent:${TOK}:1:${P(2)}`]: '1', [`wave:${TOK}:1`]: '2026-12-10' });
  const armed = n => J({ at: Date.now() - 3 * 3600e3, phone: P(n), ch: 'guests', token: TOK, nudges: 0 });
  await env.RATE.put('awaitparty:' + gid(1), armed(1)); await env.RATE.put('awaitparty:' + gid(2), armed(2));
  assert.equal((await del(env, 2)).j.changed, true);
  assert.equal(env.RATE.peek('awaitparty:' + gid(2)), null, 'the delete drops the waiting reminder');
  await env.RATE.put('awaitparty:' + gid(2), armed(2));   /* and if one were armed again, the drain itself refuses it */
  sent = [];
  assert.deepEqual(await sendTableFollowup(env, TOK, gid(2)), { ok: false, skip: true, error: 'not-a-guest' });
  assert.deepEqual(await sendConfirmedReminder(env, TOK, gid(2)), { ok: false, skip: true, error: 'not-a-guest' });
  assert.deepEqual(await _resendInvitation(env, P(2)), { ok: false, why: 'not-a-guest' });
  const nd = await _drainPartyNudges(env);
  assert.equal(nd.sent, 1, J(nd)); assert.equal(env.RATE.peek('awaitparty:' + gid(2)), null);
  assert.deepEqual(toPhone(2), [], 'nothing reached the deleted guest');
  assert.equal((await sendTableFollowup(env, TOK, gid(1))).ok, true, 'control: the live guest gets the table message');
  assert.equal((await sendConfirmedReminder(env, TOK, gid(1))).ok, true);
  assert.ok(toPhone(1).length >= 3, 'control: table + confirmed + the count reminder went to the live guest');
});

test('the send board\'s "+": a send saved for chosen guests, then one of them is deleted → the run skips him (real resolveRecipients + runBoardSends)', async () => {
  world([gRow(1), gRow(2), gRow(3)]);
  const env = env0();
  const out = [];
  const d = { deny: (status, error) => new Response(J({ ok: false, error }), { status }), okJson: o => new Response(J(o), { status: 200 }),
    access: async () => ({ me: { name: 'בודק', email: 't@example.test' }, lead: true, owner: true }), now: () => ({ day: ilDay(), hm: '11:00', ms: Date.now() }),
    snapshot: async () => snapshot, normPhone: p => String(p || '').replace(/\D/g, '').replace(/^0/, '972'), noContact: () => false, paused: async () => false, sendWindowState: () => ({ open: true }),
    guestCapacity: async () => ({ remaining: 500 }), pace: 25, phoneBlocked: async () => false, wrongNum: async () => false, undelivered: async () => ({}), blastsOff: async () => false,
    templateStatus: async () => 'APPROVED', meta: async () => ({ id: 'T1', status: 'APPROVED' }), waba: 'W',
    sendTemplate: async (e, to) => { out.push(to); return { ok: true }; }, resendInvitation: async (e, phone) => { out.push(phone); return { ok: true }; }, sendConfirmed: async (e, token, g) => { out.push(g); return { ok: true }; },
    logEvent: async () => {}, slackSend: async () => {} };
  const mk = await handleBoardSend(new Request('https://x/api/board-send', { method: 'POST', body: J({ admin_key: 'k', action: 'create', tok8: T8, kind: 'invite', rule: 'pick', ids: [gid(1), gid(2)], day: ilDay() }) }), env, '', d);
  const mj = await mk.json();
  assert.equal(mj.ok, true, J(mj)); assert.equal(mj.changed, true);
  assert.equal((await del(env, 2)).j.changed, true);
  const run = await runBoardSends(env, d);
  assert.deepEqual(out, [P(1)], 'only the live guest: ' + J(run));
  assert.deepEqual((await resolveRecipients(env, d, snapshot, { token: TOK, rule: 'all' })).list.map(g => g.gid), [gid(1), gid(3)]);
});

test('call rounds: a guest waiting for a call is deleted → the dialer does not ring him; the live guest is still rung', async () => {
  world([gRow(1, { call: 'נדרשת שיחה', w1: '2026-12-10' }), gRow(2, { call: 'נדרשת שיחה', w1: '2026-12-10' })], [evRow({ date: plus(5), w1: '2026-12-10' })]);
  for (const r of snapshot.guests.values) r[4] = '972' + r[4].slice(1);   /* the dialer takes the phone as the sheet holds it after a wave: 9725… */
  const env = env0({ [`wave:${TOK}:1`]: '2026-12-10' }, { RETELL_KEY: 'r', SHIR_FROM: '+972550000000' });
  assert.equal((await del(env, 2)).j.changed, true);
  assert.equal(rowOf(2)[21], '', 'the wait mark is gone with the delete');
  rowOf(2)[21] = 'נדרשת שיחה';   /* and even with the mark back on the row (a late write), the row is no longer the event's */
  calls = [];
  const dsp = await _runShirDispatch(env, { force: true, quiet: true, max: 6 });
  const rung = calls.filter(c => /create-phone-call/.test(c.u)).map(c => String(c.b.to_number || '').replace(/\D/g, ''));
  assert.ok(!rung.includes(P(2)), 'the deleted guest was not rung');
  assert.deepEqual(rung, [P(1)], 'control: the live guest was rung · ' + J(dsp).slice(0, 300));
});

test('a call round stored for named guests, and a single named call, then one guest is deleted: the real drain opens the round for the live guest only', async () => {
  world([gRow(1, { w1: '2026-12-10' }), gRow(2, { w1: '2026-12-10' })], [evRow({ date: plus(5), w1: '2026-12-10' })]);
  for (const r of snapshot.guests.values) r[4] = '972' + r[4].slice(1);
  const env = env0({ ['callround:' + TOK]: J({ at: ilDay(), guest_ids: [gid(1), gid(2)], scope: 'open' }), ['callone:' + gid(2)]: J({ token: TOK, at: ilDay(), note: 'בדיקה' }) }, { RETELL_KEY: 'r', SHIR_FROM: '+972550000000' });
  assert.equal((await _drainCallRounds(env, { dry: true, only: TOK })).jobs[0].would_flag, 2, 'before the delete the round is for both');
  assert.equal((await del(env, 2)).j.changed, true);
  const dry = await _drainCallRounds(env, { dry: true, only: TOK });
  assert.equal(dry.jobs[0].would_flag, 1, 'after it, for one: ' + J(dry));
  const live = await _drainCallRounds(env, {});
  assert.equal(rowOf(1)[21], 'נדרשת שיחה', 'the live guest waits for a call'); assert.equal(rowOf(2)[21], '', 'the deleted guest does not: ' + J(live).slice(0, 300));
  assert.equal(env.RATE.peek('callone:' + gid(2)), null, 'the single named call for him is dropped, not opened');
  assert.equal(env.RATE.peek('callforce:' + gid(2)), null);
});

test('every other selector of "the guests of this event": clarify round, postponement notice, SMS fallback, hostess-only confirm, the phone lookup', async () => {
  world([gRow(1, { w1: '2026-12-10' }), gRow(2, { w1: '2026-12-10' })]);
  const env = env0({ ['smsfb:' + TOK]: '1', [`wdead:${TOK}:1:${P(1)}`]: '131026', [`wdead:${TOK}:1:${P(2)}`]: '131026' }, { SMS_FALLBACK: '1', TELNYX_KEY: 'k-test', TELNYX_SMS_PROFILE: 'prof' });
  assert.equal((await del(env, 2)).j.changed, true);
  const rows = snapshot.guests.values, np = p => String(p || '').replace(/\D/g, '').replace(/^0/, '972');
  assert.deepEqual(clarifyRecipients(rows, TOK, np).map(g => g.phone), [P(1)]);
  assert.deepEqual(invitedGuests(rows, TOK, { normPhone: np }).map(g => g.phone), [P(1)]);
  assert.equal(confirmHostOnlyGuests(JSON.parse(J(snapshot)), new Set([TOK])), 1, 'hostess-only confirm: the live guest only');
  const f = async (url, init) => { sms.push(JSON.parse(init.body)); return new Response(J({ data: { id: 'm' } }), { status: 200 }); };
  const tick = await smsFallbackTick(env, TOK, { now: NOW, shabbatHold, allowTest: true, raw: snapshot, fetch: f });
  assert.deepEqual(sms.map(s => String(s.to).replace(/\D/g, '')), [P(1)], 'SMS fallback: only the live guest · ' + J(tick).slice(0, 300));
  assert.equal(tick.skipped['not-on-list'], 1);
  assert.equal(findGuestByPhone(snapshot, P(2), ilDay(), { preferContacted: true }), null, 'the phone is nobody\'s guest any more');
  assert.equal(findGuestByPhone(snapshot, P(1), ilDay()).guest_id, gid(1));
  /* a live row always wins over a deleted one for the same phone, even when only the deleted one was contacted */
  const twin = gRow(9, { tok: TOK2 }); twin[4] = local(2); rows.push(twin);
  assert.equal(findGuestByPhone(snapshot, P(2), ilDay(), { preferContacted: true }).token, TOK2);
  assert.equal(findDeletedByPhone(snapshot, P(2), np).guest_id, gid(2)); assert.equal(findDeletedByPhone(snapshot, P(2), np).token, TOK);
});

test('jobs that keep a phone or a guest id, not a row: a reopened wave (retry), a ring-back waiting in the queue, the own-buttons send, a sub-event of the event', async () => {
  /* (1) a retry: the wave is open again (no wave: flag) and both guests carry a failure strike from the first attempt */
  const W = '44444444-4444-4444-8444-444444444444';
  world([gRow(1, { tok: W }), gRow(2, { tok: W })], [evRow({ tok: W, date: plus(10), w1: ilDay() })]);
  const env = env0({ ['token:' + W]: J({ phone: '972509999999', name: 'לקוח בדיקה' }), [`wfail:${W}:1:${P(1)}`]: '1', [`wfail:${W}:1:${P(2)}`]: '1', [`wferr:${W}:1:${P(2)}`]: '131026' });
  assert.equal((await post(env, '/api/guest-delete', { token: W, action: 'delete', guest_id: 'G-44444444-2' })).j.changed, true);
  sent = [];
  const res = await _runDailyEngine(env, false, null, { force: true });
  assert.equal(res.ok, true, J(res).slice(0, 200));
  assert.ok(toPhone(1).some(m => m.type === 'template'), 'the retry reaches the live guest: ' + sent.map(m => m.to).join(','));
  assert.deepEqual(toPhone(2), [], 'and not the deleted one');

  /* (2) he rang Shir's line before the delete; the ring-back was waiting. After the delete nobody rings him, by Shir or by Noa */
  world([gRow(1, { w1: '2026-12-10' }), gRow(2, { w1: '2026-12-10' })], [evRow({ date: plus(5), w1: '2026-12-10' })]);
  for (const r of snapshot.guests.values) r[4] = '972' + r[4].slice(1);
  const cb = n => J({ phone: P(n), at: Date.now() - 20 * 60e3, why: 'missed', tries: 0 });
  const e2 = env0({ ['cbq:' + P(1)]: cb(1), ['cbq:' + P(2)]: cb(2) }, { RETELL_KEY: 'r', SHIR_FROM: '+972550000000', NOA_FROM: '+972550000001', NOA_INBOUND_AGENT: 'agent_noa', SHIR_INBOUND_AGENT: 'agent_shir' });
  assert.equal((await del(e2, 2)).j.changed, true);
  calls = [];
  const rb = await _runShirCallbacks(e2, { max: 3, force: true });
  const rung = calls.filter(c => /create-phone-call/.test(c.u)).map(c => String(c.b.to_number || '').replace(/\D/g, ''));
  assert.deepEqual(rung, [P(1)], 'only the live guest is rung back · ' + J(rb));
  assert.equal(e2.RATE.peek('cbq:' + P(2)), null, 'the waiting ring-back of the deleted guest is dropped');

  /* (3) the send of the event's own buttons to one guest id (what a scheduled one-off runs per item) */
  const d3 = { isAdmin: (e, k) => k === 'k', deny: (st, er) => new Response(J({ ok: false, error: er }), { status: st }), okJson: o => new Response(J(o)), logEvent: async () => {}, readSnapshot: async () => snapshot,
    sendTemplate: async (e, to) => { sent.push({ to }); return { ok: true }; }, templateApproved: async () => true, normPhone: p => String(p || '').replace(/\D/g, '').replace(/^0/, '972'), now: () => new Date(NOW) };
  await e2.RATE.put('btnmap:' + TOK, J({ template: 'ishur_parts_demo', buttons: { 'מגיע/ה': { rsvp: 'מגיע', part: null }, 'לא מגיע/ה': { rsvp: 'לא מגיע', part: null } } }));
  sent = [];
  const bm = async n => (await handleBtnMap(new Request('https://x/api/btnmap', { method: 'POST', body: J({ admin_key: 'k', token: TOK, action: 'send', guest_id: gid(n), dry: false }) }), e2, '', d3)).json();
  assert.equal((await bm(2)).error, 'unknown-guest');
  assert.deepEqual(sent.filter(m => m.to === P(2)), []);
  const live3 = await bm(1);
  assert.ok(live3.sent || live3.ok, 'control: the live guest is sent the buttons: ' + J(live3));

  /* (4) a sub-event (שבת חתן) takes its guests from the parent event's rows when it runs */
  assert.deepEqual(parentGuests(snapshot, TOK, d3.normPhone).map(g => g.id), [gid(1)]);
});

test('real /api/status: the deleted guest leaves the list and the totals, the board gets guest_delete {on, n}; with the switch off there is no "on"', async () => {
  world([gRow(1, { rsvp: 'מגיע', party: '2' }), gRow(2, { rsvp: 'מגיע', party: '4' }), gRow(3)]);
  const env = env0();
  const st = async (e = env) => (await post(e, '/api/status', { token: TOK })).j;
  const a = await st();
  assert.equal(a.guests.length, 3); assert.equal(a.totals.confirmed_seats, 6); assert.deepEqual(a.guest_delete, { on: true, n: 0 });
  assert.equal((await del(env, 2)).j.changed, true);
  const b = await st();
  assert.deepEqual(b.guests.map(g => g.id), [gid(1), gid(3)], 'the next status call already shows it (no stale copy)');
  assert.equal(b.totals.invitations, 2); assert.equal(b.totals.confirmed, 1); assert.equal(b.totals.confirmed_seats, 2);
  assert.deepEqual(b.guest_delete, { on: true, n: 1 });
  assert.ok(!J(b).includes('אורח בדיקה 2'), 'his name is nowhere in the board data');
  /* switch off: an event with nothing deleted gets no flag at all; one with a deleted guest keeps the chip, without "on" */
  const off = env0({}, { GUEST_DELETE: 'off' });
  assert.deepEqual((await st(off)).guest_delete, { on: false, n: 1 });
  world([gRow(1)]);
  assert.equal((await st(env0({}, { GUEST_DELETE: 'off' }))).guest_delete, undefined);
});

/* ── 4. an answer that arrives after the delete ────────────────────────────── */
test('real webhook: a deleted guest presses "מגיע" on the invitation he already had → the answer is stored, he stays deleted, NOTHING is sent back; the list shows "ענה אחרי המחיקה"', async () => {
  world([gRow(1, { w1: '2026-12-10' }), gRow(2, { w1: '2026-12-10' })]);
  const env = env0({ [`wsent:${TOK}:1:${P(1)}`]: '1', [`wsent:${TOK}:1:${P(2)}`]: '1' });
  assert.equal((await del(env, 2)).j.changed, true);
  const inbound = async (n, m) => { const payload = { entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: 'A' }, contacts: [{ wa_id: P(n), profile: { name: 'אורח' } }], messages: [{ id: 'wamid.in' + n + Math.random(), from: P(n), ...m }] } }] }] };
    const r = await worker.fetch(new Request('https://go.ishur.io/api/wa-webhook?t=v', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: J(payload) }), env, ctx); await settle(); assert.equal(r.status, 200); };
  sent = []; sheetWrites = [];
  await inbound(2, { type: 'button', button: { text: 'מגיע/ה', payload: 'מגיע/ה' } });
  assert.deepEqual(toPhone(2), [], 'no reply, no "כמה תהיו?", no gift link');
  const w = sheetWrites.find(x => x.guest_id === gid(2));
  assert.ok(w, 'the answer went to the sheet writer'); assert.equal(w.rsvp, 'מגיע'); assert.equal(w.answer, 'ענה אחרי המחיקה');
  assert.equal(rowOf(2)[28], 'removed-del:aaaaaaaa:used', 'still deleted'); assert.equal(env.RATE.peek('awaitparty:' + gid(2)), null, 'no count reminder armed');
  const rec = JSON.parse(env.RATE.peek(`gdel:${TOK}:${gid(2)}`));
  assert.equal(rec.late.outcome, 'מגיע'); assert.equal(rec.late.stored, true);
  const l = await post(env, '/api/guest-delete', { token: TOK, action: 'list' });
  assert.equal(l.j.deleted[0].late, true);
  assert.equal(buildDashboard(TOK, snapshot).totals.confirmed, 0, 'and he is not counted as coming');
  await inbound(2, { type: 'text', text: { body: 'אנחנו נגיע בשמחה' } });
  assert.deepEqual(toPhone(2), [], 'free text after the delete: kept in the record, nothing sent');
  /* control: the live guest's press is answered as always */
  await inbound(1, { type: 'button', button: { text: 'מגיע/ה', payload: 'מגיע/ה' } });
  assert.ok(toPhone(1).length >= 1, 'control: the live guest gets his reply');
});

test('lateAnswer alone: a text is kept without a sheet write; the record survives with no earlier delete record', async () => {
  const env = { RATE: kv() }; const logs = [];
  const r = await lateAnswer(env, { writeReply: async () => { throw new Error('must not be called'); }, logEvent: async (e, x) => logs.push(x) }, { guest_id: gid(1), token: TOK, name: 'דנה בדיקה' }, { kind: 'text' }, 'שלום');
  assert.deepEqual(r, { ok: true, stored: false, late: true });
  assert.equal((await readDel(env, TOK, gid(1))).late.text, 'שלום'); assert.match(logs[0].action, /לא נשלח דבר/);
});

/* ── 5. the numbers ────────────────────────────────────────────────────────── */
test('counts: the board\'s totals and list, the check-in and the seating never include a deleted guest', async () => {
  world([gRow(1, { rsvp: 'מגיע', party: '2', table: '3' }), gRow(2, { rsvp: 'מגיע', party: '4', table: '3' }), gRow(3, { rsvp: 'לא מגיע' }), gRow(4)]);
  const env = env0();
  const before = buildDashboard(TOK, snapshot);
  assert.equal(before.guests.length, 4); assert.equal(before.totals.confirmed, 2);
  await del(env, 2); await del(env, 4);
  const after = buildDashboard(TOK, snapshot);
  assert.deepEqual(after.guests.map(g => g.id), [gid(1), gid(3)]);
  assert.equal(after.totals.confirmed, 1); assert.equal(after.totals.invitations, 2); assert.equal(after.totals.confirmed_seats, 2); assert.equal(after.totals.declined, 1); assert.equal(after.totals.pending, 0);
  assert.ok(!J(after).includes('אורח בדיקה 2'), 'not anywhere in the board data');
  assert.equal(deletedCount(snapshot.guests.values, TOK), 2); assert.equal(deletedCount(snapshot.guests.values, TOK2), 0);
  /* the door: a mark for a deleted guest is refused (guestOfEvent), a live one is taken */
  assert.equal((await post(env, '/api/checkin', { token: TOK, guest_id: gid(2), arrived: 2 })).status, 404);
  assert.equal((await post(env, '/api/checkin', { token: TOK, guest_id: gid(1), arrived: 2 })).j.ok, true);
});

test('the package: a deleted guest who was never written to frees his place; one we wrote to keeps it (through the real /api/guest-add count)', async () => {
  world([gRow(1), gRow(2), gRow(3, { w1: '2026-12-10' }), gRow(4)], [evRow({ tier: '4' })]);
  const env = env0({ [`wsent:${TOK}:1:${P(4)}`]: '1' });
  const q = async () => (await post(env, '/api/guest-add', { token: TOK, query: true })).j.tier;
  assert.deepEqual(await q(), { cap: 4, used: 4, left: 0 });
  const a = await del(env, 1);
  assert.equal(a.j.deleted[0].used, false); assert.equal(rowOf(1)[28], 'removed-del:aaaaaaaa');
  assert.deepEqual(await q(), { cap: 4, used: 3, left: 1 }, 'never sent → the place is free');
  const b = await del(env, 3);
  assert.equal(b.j.deleted[0].used, true); assert.equal(rowOf(3)[28], 'removed-del:aaaaaaaa:used');
  assert.deepEqual(await q(), { cap: 4, used: 3, left: 1 }, 'a wave stamp on the row → the place stays used');
  const c = await del(env, 4);
  assert.equal(c.j.deleted[0].used, true, 'a send mark in KV (wsent:) counts as sent too');
  assert.deepEqual(await q(), { cap: 4, used: 3, left: 1 });
  /* pure: a deleted guest who is on the list again is one invitation, not two */
  const np = p => String(p || '').replace(/\D/g, '').replace(/^0/, '972');
  assert.equal(usedDeleted(snapshot.guests.values, TOK, { normPhone: np }), 2);
  assert.equal(usedDeleted(snapshot.guests.values, TOK, { normPhone: np, have: new Set([P(3)]) }), 1);
  assert.equal(usedDeleted(snapshot.guests.values, TOK2, { normPhone: np }), 0);
});

/* ── 6. restore ────────────────────────────────────────────────────────────── */
test('restore: the guest is back exactly as he was (answer, count, table, the waiting call), it is recorded, and he gets messages again', async () => {
  world([gRow(1), gRow(2, { rsvp: 'מתלבט', party: '3', table: '9', call: 'נדרשת שיחה', tries: '1' })]);
  const env = env0();
  const was = [...rowOf(2)];
  await del(env, 2);
  assert.deepEqual(guestsOf(snapshot.guests.values, TOK).map(g => g.gid), [gid(1)]);
  const r = await restore(env, 2);
  assert.equal(r.j.changed, true); assert.equal(r.j.n, 0); assert.deepEqual(r.j.restored, [{ id: gid(2), name: 'אורח בדיקה 2' }]);
  assert.deepEqual(rowOf(2), was, 'every cell is what it was before the delete');
  assert.deepEqual(guestsOf(snapshot.guests.values, TOK).map(g => g.gid), [gid(1), gid(2)], 'he is a recipient again');
  const rec = JSON.parse(env.RATE.peek(`gdel:${TOK}:${gid(2)}`));
  assert.equal(rec.restored.by, 'client'); assert.equal(rec.restored.ip, '9.9.9.9'); assert.match(rec.at, /^2026/, 'the delete itself stays on the record');
  assert.ok(env.RATE.keys('evlog:').map(k => JSON.parse(env.RATE.peek(k))).some(x => x.action === 'הלקוח שחזר מוזמן שנמחק' && /IP 9\.9\.9\.9/.test(x.detail)));
  const chg = env.RATE.keys('chg:').map(k => JSON.parse(env.RATE.peek(k)));
  assert.equal(chg.length, 2); assert.ok(chg.some(c => /מוזמן שוחזר לרשימה/.test(c.summary_he)));
  assert.equal((await restore(env, 2)).j.changed, false, 'restoring a live guest changes nothing');
  assert.equal((await post(env, '/api/guest-delete', { token: TOK, action: 'list' })).j.n, 0);
});

test('restore is refused quietly when the phone is on the list again, and when a freed place was taken since', async () => {
  world([gRow(1), gRow(2)], [evRow({ tier: '2' })]);
  const env = env0({ ['gaddbonus:' + TOK]: '-10' });
  await del(env, 2);
  const twin = gRow(7); twin[4] = local(2); snapshot.guests.values.push(twin);
  const dup = await restore(env, 2);
  assert.deepEqual([dup.status, dup.j.ok, dup.j.changed, dup.j.error], [200, false, false, 'duplicate']); assert.equal(rowOf(2)[28], 'removed-del:aaaaaaaa');
  twin[4] = local(8);   /* another person took the freed place: 2 live rows on a package of 2, 10 free extras → room for 10 more */
  assert.equal((await restore(env, 2)).j.changed, true, 'inside the package + the free extras the restore goes through');
});
test('restore never makes two live rows on one guest id, and a new guest added after a delete never takes the deleted guest\'s id', async () => {
  world([gRow(1), gRow(2)]);
  const env = env0();
  await del(env, 2);
  const add = await post(env, '/api/guest-add', { token: TOK, name: 'נועם בדיקה', phone: '0500001777', party: 2 });
  assert.equal(add.j.ok, true, J(add.j));
  const added = snapshot.guests.values.find(r => r[3] === 'נועם בדיקה') || sheetWrites.find(x => x && x.name === 'נועם בדיקה') || {};
  const newId = added[2] || added.guest_id || add.j.guest_id || '';
  assert.ok(newId && newId !== gid(2), 'the new guest has his own id: ' + newId);
  /* a row that somehow holds the same id (an old import): the restore is refused quietly */
  const twin = gRow(2); twin[3] = 'כפיל בדיקה'; twin[4] = local(55); snapshot.guests.values.push(twin);
  const r = await restore(env, 2);
  assert.deepEqual([r.j.ok, r.j.changed, r.j.error], [false, false, 'duplicate']);
  assert.equal(snapshot.guests.values.filter(x => x[2] === gid(2) && x[28] === TOK).length, 1);
});
test('where: inside the app the trail says "האפליקציה"', async () => {
  world([gRow(1)]);
  const env = env0();
  await del(env, 1, { from_app: true });
  assert.equal(JSON.parse(env.RATE.peek(`gdel:${TOK}:${gid(1)}`)).where, 'app');
  assert.ok(env.RATE.keys('evlog:').map(k => JSON.parse(env.RATE.peek(k))).some(x => /מהאפליקציה/.test(x.detail)));
});

test('restore, the ceiling (module, fake room): package 2 + 0 extras, both places live → "full"; a place that stayed used is never refused', async () => {
  const mk = (rows, room) => { const env = { RATE: kv({ ['token:' + TOK]: '{}' }), GUEST_DELETE: 'on' }; const writes = [];
    const d = { okJson: o => new Response(J(o)), deny: (s, e) => new Response(J({ ok: false, error: e }), { status: s }), tokenRecord: async () => ({}), overBudget: async () => false, logEvent: async () => {}, normPhone: p => String(p || '').replace(/\D/g, ''),
      readSnapshot: async () => ({ events: { values: [evRow()] }, guests: { values: rows } }), sheetWrite: async (e, data) => { writes.push(data); return 'ok'; }, room: async () => room };
    return { env, d, writes, call: async body => (await handleGuestDelete(new Request('https://x/api/guest-delete', { method: 'POST', body: J({ token: TOK, ...body }) }), env, '', d)).json() }; };
  const free = gRow(3); free[28] = markOf(TOK, false);
  const w1 = mk([gRow(1), gRow(2), free], { cap: 2, free: 0 });
  const r1 = await w1.call({ action: 'restore', guest_id: gid(3) });
  assert.deepEqual([r1.ok, r1.changed, r1.error], [false, false, 'full']); assert.equal(w1.writes.length, 0);
  const used = gRow(3); used[28] = markOf(TOK, true);
  const w2 = mk([gRow(1), gRow(2), used], { cap: 2, free: 0 });
  assert.equal((await w2.call({ action: 'restore', guest_id: gid(3) })).changed, true, 'his place was never given away');
  /* the sheet is out of reach → a quiet "busy", never a half-done state */
  const w3 = mk([gRow(1)], { cap: 0, free: 0 }); w3.d.sheetWrite = async () => 'failed';
  const r3 = await w3.call({ action: 'delete', guest_id: gid(1) });
  assert.deepEqual([r3.ok, r3.error, r3.changed], [false, 'busy', false]); assert.equal(w3.env.RATE.keys('gdel:').length, 0);
  /* queued in the outbox counts as done (the snapshot is already patched) */
  const w4 = mk([gRow(1)], { cap: 0, free: 0 }); w4.d.sheetWrite = async () => 'queued';
  const r4 = await w4.call({ action: 'delete', guest_id: gid(1) });
  assert.deepEqual([r4.ok, r4.changed, r4.queued], [true, true, true]);
});

/* ── 7. guardrails ─────────────────────────────────────────────────────────── */
test('guardrails: several at once with one call (≤ 50), a rate limit of 60 changes an hour per event, bad ids refused', async () => {
  world([gRow(1), gRow(2), gRow(3)]);
  const env = env0();
  const r = await post(env, '/api/guest-delete', { token: TOK, action: 'delete', ids: [gid(1), gid(2), gid(1)] });
  assert.equal(r.j.deleted.length, 2); assert.equal(r.j.n, 2); assert.deepEqual(deletedRows(snapshot.guests.values, TOK).map(x => x.r[2]), [gid(1), gid(2)]);
  const back = await post(env, '/api/guest-delete', { token: TOK, action: 'restore', ids: [gid(1), gid(2)] });
  assert.equal(back.j.restored.length, 2); assert.equal(back.j.n, 0);
  assert.equal((await post(env, '/api/guest-delete', { token: TOK, action: 'delete', ids: Array.from({ length: 51 }, (_, i) => 'G-x-' + i) })).status, 400);
  assert.equal((await post(env, '/api/guest-delete', { token: TOK, action: 'delete' })).status, 400);
  let last = null;
  for (let i = 0; i < 61; i++) last = await post(env, '/api/guest-delete', { token: TOK, action: i % 2 ? 'restore' : 'delete', guest_id: gid(3) });
  assert.equal(last.status, 429, 'the 63rd change of the hour is refused');
});

/* ── 31/12 (found at a real host, 6 days before the event): a name without a phone put on a table from the seating
   screen is a seat on the map, not one of the 10 free extra guests. The comment in /api/guest-add always said "the
   add-a-guest allowance is not used", but the allowance check ran first and refused with "limit". ─────────────── */
test('seating: a name-only seat is added when the 10 free extras are used up, and the counter does not move', async () => {
  world([gRow(1), gRow(2)], [evRow({ tier: '2' })]);
  const env = env0({ ['gadd:' + TOK]: '10' });
  const full = await post(env, '/api/guest-add', { token: TOK, name: 'אורח עם טלפון בדיקה', phone: '0500001888', party: 1 });
  assert.equal(full.j.ok, false); assert.equal(full.j.error, 'limit', 'a guest WITH a phone is still refused when the extras are used up');
  const seat = await post(env, '/api/guest-add', { token: TOK, walkin: true, seat_only: true, name: 'שם בלי טלפון בדיקה', party: 2, table: '7' });
  assert.equal(seat.status, 200, J(seat.j)); assert.equal(seat.j.ok, true, J(seat.j));
  const w = sheetWrites.find(x => x && x.event_type === 'guests_file' && /שם בלי טלפון בדיקה/.test(String(x.append_body || '')));
  assert.ok(w, 'the row went to the sheet writer');
  const row = JSON.parse(w.append_body).values[0];
  assert.equal(row[4], '', 'no phone on the row, so no send can reach it'); assert.equal(row[5], '2');
  assert.equal(env.RATE.peek('gadd:' + TOK), '10', 'the free-extras counter is untouched');
});
