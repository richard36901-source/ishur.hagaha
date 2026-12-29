/* 29/12 halls (venue.js): a file from the hall, the hall's link, the door screen. Fake names and phones only. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readHallFile, matchAssignments, tableName, hallLinkApi, buildHallView, handleHallView, handleHallLink, handleHallImport, handleDoor, extrasView, doorGuests, HALL_ID_RE } from '../venue.js';
import { arrivedView } from '../arrivals.js';

const TOK = '11111111-2222-3333-4444-555555555555', TOK2 = '99999999-2222-3333-4444-555555555555';
function fakeKv(init = {}) {
  const m = new Map(Object.entries(init)), meta = new Map();
  return { m, meta,
    get: async k => (m.has(k) ? m.get(k) : null),
    put: async (k, v, o) => { m.set(k, String(v)); if (o && o.metadata) meta.set(k, o.metadata); },
    delete: async k => { m.delete(k); meta.delete(k); },
    list: async ({ prefix }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name, metadata: meta.get(name) })), list_complete: true }) };
}
const okJson = o => new Response(JSON.stringify(o), { status: 200 });
const deny = (status, error) => new Response(JSON.stringify({ ok: false, error }), { status });
const gRow = (id, name, phone, invited, confirmed, rsvp, table, tok = TOK) => { const r = new Array(31).fill(''); r[2] = id; r[3] = name; r[4] = phone; r[5] = invited; r[13] = confirmed; r[15] = rsvp; r[28] = tok; r[30] = table; return r; };
const evRow = (tok, over = {}) => { const r = new Array(45).fill(''); r[1] = tok; r[2] = 'דנה בדיקה'; r[4] = 'אולם לדוגמה'; r[5] = 'חתונה'; r[6] = '2027-03-20'; r[34] = 'דנה ואבי בדיקה'; r[36] = '19:30'; r[37] = 'עיר לדוגמה'; Object.entries(over).forEach(([k, v]) => { r[k] = v; }); return r; };
const SNAP = () => ({ events: { values: [evRow(TOK), evRow(TOK2)] }, guests: { values: [
  gRow('G-11111111-1', 'דנה בדיקה', '972500000101', '2', '2', 'מגיע', '1'),
  gRow('G-11111111-2', 'אבי בדיקה', '972500000102', '4', '3', 'מגיע', '2'),
  gRow('G-11111111-3', 'טל לדוגמה', '972500000103', '2', '', 'לא מגיע', ''),
  gRow('G-11111111-4', 'רון ניסיון', '972500000104', '2', '', '', '1'),
  gRow('G-11111111-5', 'נועה מבחן', '', '1', '1', 'מגיע', ''),
  gRow('G-99999999-1', 'אורח אחר', '972500000999', '5', '5', 'מגיע', '7', TOK2),
] } });
const deps = (kv, over = {}) => ({ okJson, deny, overBudget: async () => false, tokenRecord: async (e, t) => (t === TOK ? { phone: '972500000001' } : null), readSnapshot: async () => SNAP(),
  kvPrefixPar: async (env, prefix) => { const o = {}; for (const [k, v] of env.RATE.m) if (k.startsWith(prefix)) o[k.slice(prefix.length)] = v; return o; },
  ilDate: () => '2027-03-20', logEvent: async () => {}, guestKnown: async (e, tok, gid) => gid.startsWith('G-' + tok.slice(0, 8) + '-'), parseGuestFile: () => [], ...over });
const post = body => new Request('https://x/api', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4' }, body: JSON.stringify(body) });

/* ── a file from the hall ── */
test('a table name loses "שולחן", a trailing .0 and anything past 12 letters', () => {
  assert.equal(tableName('שולחן 5'), '5'); assert.equal(tableName('12.0'), '12'); assert.equal(tableName('Table no. 7'), '7');
  assert.equal(tableName('  אבירים  '), 'אבירים'); assert.equal(tableName('שולחן ארוך מאוד מאוד מאוד').length <= 12, true);
});
test('a table list is read with its columns in any order', () => {
  const a = readHallFile([['מקומות', 'הערות', 'מספר שולחן'], ['12', '', '1'], ['10', 'ליד הבמה', '2'], ['', '', ''], ['14', '', 'אבירים']]);
  assert.equal(a.kind, 'tables'); assert.deepEqual(a.tables, [{ name: '1', cap: 12 }, { name: '2', cap: 10 }, { name: 'אבירים', cap: 14 }]);
  const b = readHallFile([['Table', 'Seats'], ['1', '8'], ['2', '8']]);
  assert.deepEqual(b.tables, [{ name: '1', cap: 8 }, { name: '2', cap: 8 }]);
});
test('a table list with no header is "name, seats"; a table with no seats keeps the map\'s own number', () => {
  const a = readHallFile([['1', '12'], ['2', '10'], ['3', '']]);
  assert.equal(a.kind, 'tables'); assert.deepEqual(a.tables, [{ name: '1', cap: 12 }, { name: '2', cap: 10 }, { name: '3', cap: null }]);
});
test('more than 80 tables: 80 are kept and the rest are counted, seats stop at 60', () => {
  const rows = [['שולחן', 'מקומות']]; for (let i = 1; i <= 95; i++) rows.push([String(i), '200']);
  const a = readHallFile(rows); assert.equal(a.tables.length, 80); assert.equal(a.more, 15); assert.equal(a.tables[0].cap, 60);
});
test('a seating file is read by its headers: name, phone and table in any order', () => {
  const a = readHallFile([['רשימת הושבה'], ['שולחן', 'טלפון', 'כמות', 'שם מלא'], ['5', '050-0000101', '2', 'דנה בדיקה'], ['שולחן 7', '', '4', 'אבי בדיקה'], ['', '0500000103', '1', 'טל לדוגמה']]);
  assert.equal(a.kind, 'assign'); assert.equal(a.no_table, 1);
  assert.deepEqual(a.rows, [{ name: 'דנה בדיקה', phone: '972500000101', table: '5' }, { name: 'אבי בדיקה', phone: '', table: '7' }]);
});
test('first name + family name are joined; a file with no table column is not guessed', () => {
  const a = readHallFile([['שם פרטי', 'שם משפחה', 'מס שולחן'], ['דנה', 'בדיקה', '3']]);
  assert.deepEqual(a.rows, [{ name: 'דנה בדיקה', phone: '', table: '3' }]);
  assert.equal(readHallFile([['שם', 'טלפון'], ['דנה בדיקה', '0500000101']]).kind, 'unknown');
  assert.equal(readHallFile([['דנה בדיקה', '0500000101', '4']]).kind, 'unknown');
  assert.equal(readHallFile([]).kind, 'unknown');
});
test('a row finds its guest by the phone first, then by the exact name; a name two guests carry is not found', () => {
  const guests = [{ id: 'a', name: 'דנה בדיקה', phone: '972500000101' }, { id: 'b', name: 'אבי  בדיקה', phone: '0500000102' }, { id: 'c', name: 'טל לדוגמה', phone: '' }, { id: 'd', name: 'טל לדוגמה', phone: '' }, { id: 'e', name: 'רון ניסיון', phone: '972500000105' }, { id: 'f', name: 'רונית ניסיון', phone: '972500000105' }];
  const m = matchAssignments(guests, [
    { name: 'שם אחר לגמרי', phone: '972500000101', table: '1' },   /* the phone wins over the name */
    { name: 'אבי בדיקה', phone: '', table: '2' },                    /* spaces do not matter */
    { name: 'טל לדוגמה', phone: '', table: '3' },                    /* two guests with this name */
    { name: 'לא קיים', phone: '972500000199', table: '4' },
    { name: 'רונית ניסיון', phone: '972500000105', table: '5' },     /* a shared phone is settled by the name */
    { name: 'דנה בדיקה', phone: '972500000101', table: '9' },        /* the same guest again */
  ]);
  assert.deepEqual(m.updates.map(u => [u.id, u.table, u.by]), [['a', '1', 'phone'], ['b', '2', 'name'], ['f', '5', 'phone']]);
  assert.deepEqual(m.not_found.map(n => [n.name, n.why]), [['טל לדוגמה', 'several'], ['לא קיים', 'none']]);
  assert.equal(m.repeats, 1);
  assert.ok(!JSON.stringify(m.not_found).includes('972500000199'), 'a full phone never comes back in the preview');
});
test('the import route reads only: a preview of this event\'s guests, nothing is written', async () => {
  const kv = fakeKv(), env = { RATE: kv };
  const fd = new FormData(); fd.append('token', TOK); fd.append('file', new File(['x'], 'hall.csv'));
  const rows = [['שם', 'טלפון', 'שולחן'], ['דנה בדיקה', '0500000101', '8'], ['אורח אחר', '0500000999', '3'], ['נועה מבחן', '', '4']];
  const r = await handleHallImport(new Request('https://x/api/hall-import', { method: 'POST', body: fd }), env, '', deps(kv, { parseGuestFile: () => rows }));
  const j = await r.json();
  assert.equal(j.kind, 'assign'); assert.deepEqual(j.updates.map(u => [u.id, u.table]), [['G-11111111-1', '8'], ['G-11111111-5', '4']]);
  assert.equal(j.not_found_n, 1, 'a guest of another event is never matched');
  assert.equal(kv.m.size, 0);
  const fd2 = new FormData(); fd2.append('token', TOK2); fd2.append('file', new File(['x'], 'hall.csv'));
  assert.equal((await handleHallImport(new Request('https://x/api/hall-import', { method: 'POST', body: fd2 }), env, '', deps(kv))).status, 404);
  const fd3 = new FormData(); fd3.append('token', TOK); fd3.append('file', new File(['x'], 'hall.pdf'));
  assert.equal((await (await handleHallImport(new Request('https://x/api/hall-import', { method: 'POST', body: fd3 }), env, '', deps(kv))).json()).error, 'bad-file');
});

/* ── the hall's link ── */
test('the link is made once, its id is 128 random bits and never the board token', async () => {
  const kv = fakeKv(), env = { RATE: kv };
  assert.deepEqual(await hallLinkApi(env, TOK, {}), { ok: true, exists: false, on: false, phones: false, id: '', changed: false });
  const a = await hallLinkApi(env, TOK, { action: 'create' });
  assert.ok(HALL_ID_RE.test(a.id)); assert.equal(a.on, true); assert.equal(a.phones, false); assert.equal(a.changed, true);
  assert.ok(!TOK.replace(/-/g, '').includes(a.id) && !a.id.includes(TOK.slice(0, 8)));
  const b = await hallLinkApi(env, TOK, { action: 'create' });
  assert.equal(b.id, a.id); assert.equal(b.changed, false);
  const c = await hallLinkApi(env, TOK2, { action: 'create' });
  assert.notEqual(c.id, a.id);
});
test('off hides the id and the page answers 404; on brings the same address back; "new" kills the old address', async () => {
  const kv = fakeKv(), env = { RATE: kv }, d = deps(kv);
  const a = await hallLinkApi(env, TOK, { action: 'create' });
  assert.equal((await handleHallView(post({ h: a.id }), env, '', d)).status, 200);
  const off = await hallLinkApi(env, TOK, { action: 'off' });
  assert.equal(off.id, ''); assert.equal(off.on, false); assert.equal(off.exists, true);
  assert.equal((await handleHallView(post({ h: a.id }), env, '', d)).status, 404);
  const on = await hallLinkApi(env, TOK, { action: 'on' });
  assert.equal(on.id, a.id);
  const nw = await hallLinkApi(env, TOK, { action: 'new' });
  assert.notEqual(nw.id, a.id);
  assert.equal((await handleHallView(post({ h: a.id }), env, '', d)).status, 404);
  assert.equal((await handleHallView(post({ h: nw.id }), env, '', d)).status, 200);
});
test('the hall page: no board token, no guest id, no phone digits while the phones switch is off', async () => {
  const kv = fakeKv({ ['arrived:' + TOK + ':G-11111111-2']: '2', ['seatplan:' + TOK]: JSON.stringify({ tables: [{ name: '1', cap: 10 }, { name: '2', cap: 12 }, { name: '3', cap: 8 }] }) }), env = { RATE: kv }, d = deps(kv);
  const a = await hallLinkApi(env, TOK, { action: 'create' });
  const txt = await (await handleHallView(post({ h: a.id }), env, '', d)).text(), j = JSON.parse(txt);
  assert.ok(!txt.includes(TOK) && !txt.includes(TOK.slice(0, 8)), 'no board token and no guest id');
  assert.ok(!/\d{7,}/.test(txt.replace(/"at":"[^"]+"/, '')), 'no phone digits');
  assert.ok(!txt.includes('אורח אחר') && !txt.includes('טל לדוגמה') && !txt.includes('רון ניסיון'), 'only this event, only who is coming');
  assert.deepEqual(j.totals, { invitations: 3, seats: 6, arrived: 2, arrived_invitations: 1, walkins: 0 });   /* 29/12 evening: walkins added beside the count (owner's rule) */
  assert.deepEqual(j.tables.map(t => [t.name, t.cap, t.seats, t.arrived, t.guests.length]), [['1', 10, 2, 0, 1], ['2', 12, 3, 2, 1], ['3', 8, 0, 0, 0]]);
  assert.deepEqual(j.no_table.map(g => g.name), ['נועה מבחן']);
  assert.equal(j.event.name, 'דנה ואבי בדיקה'); assert.equal(j.phones, false);
  /* the switch on: phones in a readable form */
  await hallLinkApi(env, TOK, { action: 'phones', phones: true });
  const j2 = await (await handleHallView(post({ h: a.id }), env, '', d)).json();
  assert.equal(j2.tables[0].guests[0].phone, '050-0000101');
});
test('a wrong id, a cancelled event and an id of the wrong shape all answer the same 404', async () => {
  const kv = fakeKv(), env = { RATE: kv };
  const a = await hallLinkApi(env, TOK, { action: 'create' });
  const cancelled = deps(kv, { readSnapshot: async () => ({ events: { values: [evRow(TOK, { 27: 'כן' })] }, guests: { values: [] } }) });
  for (const [h, d] of [['0'.repeat(32), deps(kv)], [TOK, deps(kv)], ['../x', deps(kv)], [a.id, cancelled]]) {
    const r = await handleHallView(post({ h }), env, '', d); assert.equal(r.status, 404); assert.equal((await r.json()).error, 'not-found');
  }
});
test('the link route needs a board token of a real event and logs a change', async () => {
  const kv = fakeKv(), env = { RATE: kv }; const logs = [];
  const d = deps(kv, { logEvent: async (e, x) => { logs.push(x.action); } });
  assert.equal((await handleHallLink(post({ token: TOK2, action: 'create' }), env, '', d)).status, 404);
  assert.equal((await handleHallLink(post({ token: 'x', action: 'create' }), env, '', d)).status, 404);
  const j = await (await handleHallLink(post({ token: TOK, action: 'create' }), env, '', d)).json();
  assert.ok(HALL_ID_RE.test(j.id)); assert.equal(logs.length, 1);
  await handleHallLink(post({ token: TOK }), env, '', d); assert.equal(logs.length, 1, 'a read is not a change');
});
test('one party at two tables shows at both, with the kept counts', () => {
  const raw = { events: { values: [evRow(TOK)] }, guests: { values: [gRow('G-11111111-1', 'דנה בדיקה', '', '6', '6', 'מגיע', '1, 2')] } };
  const v = buildHallView(raw, TOK, { arrived: { 'G-11111111-1': 5 }, plan: { tables: [{ name: '1', cap: 10 }, { name: '2', cap: 10 }], splits: { 'G-11111111-1': { main: '1', parts: [{ t: '2', n: 2 }] } } } });
  assert.deepEqual(v.tables.map(t => [t.name, t.seats, t.arrived]), [['1', 4, 4], ['2', 2, 1]]);
  assert.equal(v.totals.seats, 6); assert.equal(v.totals.arrived, 5);
});

/* ── the door ── */
const SID = 'ab'.repeat(12), HPHONE = '972500000777';
const doorKv = (over = {}) => fakeKv({ ['staffsid:' + SID]: HPHONE, ['staff:' + HPHONE]: JSON.stringify({ name: 'הילה בדיקה', sid: SID }), ['hostessbook:' + TOK]: JSON.stringify({ date: '2027-03-20', name: 'דנה ואבי בדיקה' }), ['hostassign:' + TOK.slice(0, 8)]: JSON.stringify([HPHONE]), ...over });
test('the door opens by the hostess link only, for an event she is assigned to today', async () => {
  const kv = doorKv(), env = { RATE: kv }, d = deps(kv);
  assert.equal((await handleDoor(post({ s: 'cd'.repeat(12) }), env, '', d)).status, 403);
  assert.equal((await handleDoor(post({ s: TOK }), env, '', d)).status, 403);
  const txt = await (await handleDoor(post({ s: SID }), env, '', d)).text(), j = JSON.parse(txt);
  assert.equal(j.ok, true); assert.equal(j.guests.length, 5); assert.equal(j.event, 'דנה ואבי בדיקה');
  assert.ok(!txt.includes(TOK), 'the board token never reaches her phone');
  assert.ok(!/9725\d{8}/.test(txt), 'no full phone');
  assert.deepEqual(j.guests[0], { id: 'G-11111111-1', name: 'דנה בדיקה', n: 2, table: '1', st: 'yes', p4: '0101' });
  /* another day: nothing */
  const j2 = await (await handleDoor(post({ s: SID }), env, '', deps(kv, { ilDate: () => '2027-03-21' }))).json();
  assert.equal(j2.none, true); assert.equal(j2.guests, undefined);
  /* not assigned: nothing */
  const kv3 = doorKv({ ['hostassign:' + TOK.slice(0, 8)]: JSON.stringify(['972500000888']) });
  assert.equal((await (await handleDoor(post({ s: SID }), { RATE: kv3 }, '', deps(kv3))).json()).none, true);
});
test('a mark is an absolute count: sent twice it stays the same, 0 takes it back, the board reads the same key', async () => {
  const kv = doorKv(), env = { RATE: kv }, d = deps(kv);
  const send = marks => handleDoor(post({ s: SID, action: 'sync', marks }), env, '', d).then(r => r.json());
  let j = await send([{ id: 'G-11111111-2', n: 3 }]);
  assert.deepEqual(j.done.marks, ['G-11111111-2']); assert.equal(j.arrived['G-11111111-2'], 3);
  j = await send([{ id: 'G-11111111-2', n: 3 }]);
  assert.equal(kv.m.get('arrived:' + TOK + ':G-11111111-2'), '3');
  assert.equal(arrivedView(await d.kvPrefixPar(env, 'arrived:' + TOK + ':'), JSON.parse(kv.m.get('arrnew:' + TOK))).total, 3);
  j = await send([{ id: 'G-11111111-2', n: 0 }]);
  assert.equal(kv.m.has('arrived:' + TOK + ':G-11111111-2'), false); assert.equal(j.arrived['G-11111111-2'], undefined);
  j = await send([{ id: 'G-99999999-1', n: 2 }, { id: 'x'.repeat(80), n: 1 }]);
  assert.deepEqual(j.done.refused, ['G-99999999-1']); assert.equal(kv.m.has('arrived:' + TOK + ':G-99999999-1'), false);
});
test('two phones: a mark from one shows in the other\'s next poll', async () => {
  const SID2 = 'ef'.repeat(12), P2 = '972500000778';
  const kv = doorKv({ ['staffsid:' + SID2]: P2, ['staff:' + P2]: JSON.stringify({ name: 'מור בדיקה' }), ['hostassign:' + TOK.slice(0, 8)]: JSON.stringify([HPHONE, P2]) }), env = { RATE: kv }, d = deps(kv);
  await handleDoor(post({ s: SID, action: 'sync', marks: [{ id: 'G-11111111-1', n: 2 }], adds: [{ id: 'x1abcdefgh', name: 'אורח לדוגמה', n: 2, table: '4', at: 5 }] }), env, '', d);
  const j = await (await handleDoor(post({ s: SID2, action: 'poll' }), env, '', d)).json();
  assert.equal(j.arrived['G-11111111-1'], 2); assert.equal(j.guests, undefined, 'a poll is small: no guest list');
  assert.deepEqual(j.extras.map(x => [x.name, x.n, x.table, x.by]), [['אורח לדוגמה', 2, '4', 'הילה בדיקה']]);
});
test('"not on the list" is its own list: one key per entry, never a guest row, the same entry twice is one', async () => {
  const kv = doorKv(), env = { RATE: kv }, d = deps(kv);
  const add = { id: 'x1abcdefgh', name: ' אורח  <b>לדוגמה ', n: 3, table: 'שולחן 4', at: 5 };
  await handleDoor(post({ s: SID, action: 'sync', adds: [add] }), env, '', d);
  const j = await (await handleDoor(post({ s: SID, action: 'sync', adds: [add, { id: 'BAD ID', name: 'x' }, { id: 'x2abcdefgh', name: 'א' }] }), env, '', d)).json();
  assert.deepEqual(j.done.adds, ['x1abcdefgh']);
  assert.deepEqual(j.extras.map(x => [x.id, x.name, x.n, x.table]), [['x1abcdefgh', 'אורח bלדוגמה', 3, '4']]);
  assert.equal([...kv.m.keys()].filter(k => k.startsWith('doorx:')).length, 1);
  const j2 = await (await handleDoor(post({ s: SID, action: 'sync', dels: ['x1abcdefgh'] }), env, '', d)).json();
  assert.deepEqual(j2.extras, []);
});
test('an entry of the last minutes shows before list() knows it, and a fresh removal hides a listed one', () => {
  const now = 1e12;
  const v = extrasView({ a: { n: 'אחד', c: 1, t: '', by: '', at: 1 }, b: { n: 'שניים', c: 2, t: '', by: '', at: 2 } }, { b: { del: 1, w: now - 5 }, c: { n: 'שלוש', c: 3, t: '2', by: '', at: 3, w: now - 5 }, d: { n: 'ישן', c: 1, w: now - 11 * 60000 } }, now);
  assert.deepEqual(v.map(x => x.id), ['a', 'c']);
});
test('two events on one day: she chooses, by an id that is not the token', async () => {
  const TOK3 = '77777777-2222-3333-4444-555555555555';
  const kv = doorKv({ ['hostessbook:' + TOK3]: JSON.stringify({ date: '2027-03-20', name: 'בר מצווה לדוגמה' }), ['hostassign:' + TOK3.slice(0, 8)]: JSON.stringify([HPHONE]) }), env = { RATE: kv }, d = deps(kv);
  const txt = await (await handleDoor(post({ s: SID }), env, '', d)).text(), j = JSON.parse(txt);
  assert.equal(j.choose.length, 2); assert.ok(!txt.includes(TOK) && !txt.includes(TOK3) && !txt.includes('11111111'));
  const pick = j.choose.find(c => c.name === 'דנה ואבי בדיקה');
  const j2 = await (await handleDoor(post({ s: SID, ev: pick.ev }), env, '', d)).json();
  assert.equal(j2.guests.length, 5);
});
test('the door list: who said no is marked, a guest with no phone has no digits', () => {
  const g = doorGuests(SNAP(), TOK);
  assert.deepEqual(g.map(x => x.st), ['yes', 'yes', 'no', 'wait', 'yes']); assert.equal(g[4].p4, ''); assert.equal(g[1].n, 3); assert.equal(g[3].n, 2);
});
