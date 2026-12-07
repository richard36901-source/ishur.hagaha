import test from 'node:test'; import assert from 'node:assert/strict';
import { calTitle, calTimes, calDescription, calLocation, calBody, calEventId, desiredEvents, hostessCalReconcile, bodyHash } from '../hostess-cal.js';

const EV = { name: 'נעם ונעמה', occasion: 'חתונה', n: 2 };

test('title: all assigned → names joined with +, no 🔴', () => {
  assert.equal(calTitle({ ...EV, names: ['דנה', 'מאיה'] }), 'דנה + מאיה · חתונה נעם ונעמה');
});
test('title: none assigned → 🔴 with the missing count', () => {
  assert.equal(calTitle({ ...EV, names: [] }), '🔴 2 דיילות חסרות · חתונה נעם ונעמה');
});
test('title: partly assigned → 🔴, the name, and one missing (singular)', () => {
  assert.equal(calTitle({ ...EV, names: ['דנה'] }), '🔴 דנה · דיילת חסרה · חתונה נעם ונעמה');
});
test('title: one bought, none assigned → singular', () => {
  assert.equal(calTitle({ ...EV, n: 1, names: [] }), '🔴 דיילת חסרה · חתונה נעם ונעמה');
});
test('title: the occasion is not repeated when the name already starts with it', () => {
  assert.equal(calTitle({ name: 'חתונה של נעם', occasion: 'חתונה', n: 1, names: ['דנה'] }), 'דנה · חתונה של נעם');
});

test('time: start = reception − 40 min, end = +3h when no chuppah', () => {
  assert.deepEqual(calTimes('2027-01-06', '19:30'), { start: '2027-01-06T18:50:00', end: '2027-01-06T21:50:00' });
});
test('time: end at the chuppah when known; a chuppah after midnight goes to the next day', () => {
  assert.deepEqual(calTimes('2027-01-06', '19:00', '20:30'), { start: '2027-01-06T18:20:00', end: '2027-01-06T20:30:00' });
  assert.equal(calTimes('2027-01-06', '22:00', '00:30').end, '2027-01-07T00:30:00');
});
test('time: reception 00:20 → arrival the evening before; bad reception → 19:00; bad date → null', () => {
  assert.equal(calTimes('2027-01-06', '00:20').start, '2027-01-05T23:40:00');
  assert.equal(calTimes('2027-01-06', '').start, '2027-01-06T18:20:00');
  assert.equal(calTimes('06/01/2027', '19:00'), null);
});
test('body: local times with Asia/Jerusalem, fixed base32hex id', () => {
  const b = calBody({ ...EV, token: 'ab12cd34-0000-4000-8000-00000000000f', date: '2027-07-01', reception: '20:00', assigned: [] });
  assert.equal(b.start.timeZone, 'Asia/Jerusalem'); assert.equal(b.start.dateTime, '2027-07-01T19:20:00');
  assert.equal(b.id, calEventId('ab12cd34-0000-4000-8000-00000000000f')); assert.match(b.id, /^[a-v0-9]{5,1024}$/);
});

test('description: every field, Waze only when given, travel note outside the centre', () => {
  const d = calDescription({ name: 'נעם ונעמה', buyer: 'נעמה כהן', phone: '972541234567', occasion: 'חתונה', guests: 320, n: 2, reception: '19:30',
    assigned: [{ name: 'דנה', phone: '972501112222' }], waze: 'https://waze.com/ul/abc', center: false });
  for (const s of ['מארחים: נעם ונעמה', 'לקוח: נעמה כהן', 'טלפון לקוח: 0541234567', 'סוג אירוע: חתונה', 'מוזמנים: 320', 'דיילות שנקנו: 2',
    '• דנה 0501112222', '🔴 חסרות 1 מתוך 2', 'ניווט (Waze): https://waze.com/ul/abc', '₪250', 'מסך דיילות: https://ishur.io/next/calendar.html', 'הגעת דיילות 40 דק׳ לפני'])
    assert.ok(d.includes(s), s);
  const plain = calDescription({ name: 'x', n: 1, assigned: [{ name: 'דנה' }], center: true });
  assert.ok(!/waze|maps|google/i.test(plain)); assert.ok(!plain.includes('🔴')); assert.ok(!plain.includes('₪250'));
});
test('location: venue (name + address) and the city, city not repeated', () => {
  assert.equal(calLocation({ venue: 'אולמי הגן רחוב הרצל 5', city: 'אשדוד' }), 'אולמי הגן רחוב הרצל 5, אשדוד');
  assert.equal(calLocation({ venue: 'אולמי הגן, אשדוד', city: 'אשדוד' }), 'אולמי הגן, אשדוד');
});

const T1 = '11111111-aaaa-4000-8000-000000000001', T2 = '22222222-bbbb-4000-8000-000000000002', T3 = '33333333-cccc-4000-8000-000000000003';
const row = (tok, date, extra = {}) => { const r = []; r[1] = tok; r[2] = 'קונה'; r[3] = '0541234567'; r[5] = 'חתונה'; r[6] = date; r[8] = '1500'; r[34] = 'נעם ונעמה'; r[36] = '19:00'; r[37] = 'אשדוד'; r[38] = 'אולם הגן הרצל 5'; Object.assign(r, extra); return r; };

test('desired set: future + paid + not cancelled; names from staff; Waze only when valid', () => {
  const out = desiredEvents({
    books: { [T1]: JSON.stringify({ n: 2, center: false, reception: '19:30' }) },
    bought: { [T2]: JSON.stringify({ n: 1 }), [T3]: JSON.stringify({ n: 1 }) },
    asg: { '11111111': JSON.stringify(['972501112222']) }, staff: { '972501112222': JSON.stringify({ name: 'דנה' }) },
    nav: { [T1]: 'https://waze.com/ul/x', [T2]: 'https://evil.example' },
    rows: [row(T1, '2027-01-06'), row(T2, '2027-01-07'), row(T3, '2027-01-08', { 27: 'כן' })], guestsBy: { [T1]: 300 }, today: '2026-12-07',
    navOk: u => u.startsWith('https://waze.com/'),
  });
  assert.deepEqual(out.map(e => e.tok8), ['11111111', '22222222']);
  assert.deepEqual(out[0].assigned, [{ phone: '972501112222', name: 'דנה' }]);
  assert.equal(out[0].waze, 'https://waze.com/ul/x'); assert.equal(out[1].waze, '');
  assert.equal(out[0].reception, '19:30'); assert.equal(out[0].guests, 300); assert.equal(out[0].center, false);
  assert.equal(desiredEvents({ bought: { [T1]: '{"n":1}' }, rows: [row(T1, '2026-12-01')], today: '2026-12-07' }).length, 0);   /* past */
});

/* reconcile against a fake KV + fake Google */
const kv = init => { const m = new Map(Object.entries(init)); return { m,
  get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); }, list: async () => ({ keys: [], list_complete: true }) }; };
const prefixOf = store => async (env, p) => Object.fromEntries([...store.m].filter(([k]) => k.startsWith(p)).map(([k, v]) => [k.slice(p.length), v]));
const google = () => { const calls = []; const f = async (url, o = {}) => { calls.push({ url: String(url), method: o.method || 'GET', body: o.body ? JSON.parse(o.body) : null });
  if (String(url).startsWith('https://oauth2')) return new Response(JSON.stringify({ access_token: 't', expires_in: 3600 }));
  return new Response('{}', { status: 200 }); }; f.calls = calls; return f; };

test('reconcile: creates once, unchanged → no call, assignment → update, cancelled → delete', async () => {
  const store = kv({ ['hostess:' + T1]: '{"n":2}', 'gsa:caltoken': JSON.stringify({ token: 't', exp: Date.now() + 3600e3 }) });
  const env = { RATE: store }; let rows = [row(T1, '2027-01-06')];
  const deps = f => ({ kvPrefix: prefixOf(store), readSnapshot: async () => ({ events: { values: rows }, guests: { values: [] } }), fetcher: f, now: Date.parse('2026-12-07T10:00:00Z') });
  let f = google(); let r = await hostessCalReconcile(env, deps(f));
  assert.equal(r.created, 1); assert.equal(f.calls[0].method, 'POST'); assert.match(f.calls[0].body.summary, /^🔴 2 דיילות חסרות/);
  f = google(); r = await hostessCalReconcile(env, deps(f)); assert.equal(r.same, 1); assert.equal(f.calls.length, 0);
  store.m.set('hostassign:11111111', '["972501112222","972503334444"]'); store.m.set('staff:972501112222', '{"name":"דנה"}'); store.m.set('staff:972503334444', '{"name":"מאיה"}');
  f = google(); r = await hostessCalReconcile(env, deps(f)); assert.equal(r.updated, 1); assert.equal(f.calls[0].body.summary, 'דנה + מאיה · חתונה נעם ונעמה');
  rows = [row(T1, '2027-01-06', { 27: 'כן' })];
  f = google(); r = await hostessCalReconcile(env, deps(f)); assert.equal(r.deleted, 1); assert.equal(f.calls[0].method, 'DELETE'); assert.ok(!store.m.has('hcal:' + T1));
});
test('reconcile: no snapshot → nothing is deleted', async () => {
  const store = kv({ ['hcal:' + T1]: JSON.stringify({ id: 'x', h: 'y', date: '2027-01-06' }) });
  const f = google();
  const r = await hostessCalReconcile({ RATE: store }, { kvPrefix: prefixOf(store), readSnapshot: async () => null, fetcher: f });
  assert.equal(r.ok, false); assert.equal(f.calls.length, 0); assert.ok(store.m.has('hcal:' + T1));
});
test('bodyHash changes with the title', () => {
  const b = calBody({ ...EV, token: T1, date: '2027-01-06', reception: '19:00', assigned: [] });
  assert.notEqual(bodyHash(b), bodyHash({ ...b, summary: 'x' }));
});
