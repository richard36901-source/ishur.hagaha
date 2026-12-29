// node --test worker/test/crew.test.mjs — the staff module (worker/crew.js): the permission table, Israel time,
// availability, conflicts, hours and earnings (pure), and POST /api/crew against a fake KV.
import test from 'node:test'; import assert from 'node:assert/strict';
import { ROLES, ACTION_IDS, can, SCREENS, permsOf, ilDay, ilHm, ilEpoch, validDate, addDays, dowOf, weekStart, monthEnd, normRanges, normAvail, availOn, covers, planAvail,
  shabbatClash, overlaps, shiftError, conflictsOf, blocking, HARD, plannedHours, repMonth, earnings, stillAhead, normCfg, crewRoute, ROUTE_ACTIONS } from '../crew.js';
import { quietRead } from '../team-log.js';

/* ── §1 permissions: the expected table is written by hand, role by role ── */
const EXPECT = {
  //                   owner manager rep hostess
  'week.own':        [1, 1, 1, 1],
  'avail.own':       [0, 0, 1, 1],
  'hours.own':       [0, 0, 1, 1],
  'pay.own':         [0, 0, 1, 1],
  'clock.self':      [0, 0, 1, 0],
  'checkin.event':   [0, 0, 0, 1],
  'queue.calls':     [1, 1, 1, 0],
  'events.assigned': [1, 1, 0, 1],
  'team.view':       [1, 1, 0, 0],
  'shift.assign':    [1, 1, 0, 0],
  'avail.any':       [1, 1, 0, 0],
  'hours.all':       [1, 1, 0, 0],
  'hours.fix':       [1, 1, 0, 0],
  'attend.view':     [1, 1, 0, 0],   // 29/12 the attendance tab
  'pay.all':         [1, 0, 0, 0],
  'pay.rates':       [1, 0, 0, 0],
  'settings.owner':  [1, 0, 0, 0],
};
test('permissions: every role × action matches the hand-written table', () => {
  assert.deepEqual(ROLES, ['owner', 'manager', 'rep', 'hostess']);
  assert.deepEqual([...ACTION_IDS].sort(), Object.keys(EXPECT).sort(), 'an action was added or removed: update the table on purpose');
  for (const [action, row] of Object.entries(EXPECT)) ROLES.forEach((role, i) => assert.equal(can(role, action), !!row[i], `${role} × ${action}`));
});
test('permissions: the manager sees pay only when the owner allows it; nothing else changes with the setting', () => {
  assert.equal(can('manager', 'pay.all', { managerSeesPay: true }), true);
  assert.equal(can('manager', 'pay.all', { managerSeesPay: 'yes' }), false);
  assert.equal(can('manager', 'pay.rates', { managerSeesPay: true }), false);
  assert.equal(can('manager', 'settings.owner', { managerSeesPay: true }), false);
  for (const r of ['rep', 'hostess']) for (const a of ['pay.all', 'pay.rates', 'team.view', 'hours.all']) assert.equal(can(r, a, { managerSeesPay: true }), false, r + a);
});
test('permissions: an unknown role or action is always refused', () => {
  for (const a of ACTION_IDS) { assert.equal(can('designer', a), false); assert.equal(can('', a), false); assert.equal(can(undefined, a), false); assert.equal(can('__proto__', a), false); }
  for (const r of ROLES) { assert.equal(can(r, 'nope'), false); assert.equal(can(r, 'toString'), false); assert.equal(can(r, 'constructor'), false); assert.equal(can(r, ''), false); }
});
/* 29/12 the rule changed on purpose (Richard asked for an attendance tab for the leads): the owner has six tabs, the
   manager five; the staff still have three */
test('screens: each role gets only its own tabs; the staff three, the leads one more for attendance', () => {
  assert.deepEqual(SCREENS.owner, ['week', 'calendar', 'attend', 'team', 'hours', 'settings']);
  assert.deepEqual(SCREENS.manager, ['week', 'calendar', 'attend', 'team', 'hours']);
  assert.deepEqual(SCREENS.rep, ['week', 'avail', 'hours']); assert.deepEqual(SCREENS.hostess, ['week', 'avail', 'hours']);
  for (const r of ROLES) assert.ok(SCREENS[r].length <= 6);
  assert.ok(!permsOf('manager').includes('pay.all') && permsOf('manager', { managerSeesPay: true }).includes('pay.all'));
});

/* ── §2 Israel time ── */
test('Israel time: winter and summer offsets, the two clock-change days, and the day that starts before UTC does', () => {
  assert.equal(ilEpoch('2027-01-13', '11:00'), Date.UTC(2027, 0, 13, 9, 0));     // winter, UTC+2
  assert.equal(ilEpoch('2027-07-13', '11:00'), Date.UTC(2027, 6, 13, 8, 0));     // summer, UTC+3
  assert.equal(ilEpoch('2027-03-25', '12:00'), Date.UTC(2027, 2, 25, 10, 0));    // the day before the clocks move
  assert.equal(ilEpoch('2027-03-26', '12:00'), Date.UTC(2027, 2, 26, 9, 0));     // the day they move forward (Friday 26/03/2027)
  assert.equal(ilEpoch('2027-10-31', '12:00'), Date.UTC(2027, 9, 31, 10, 0));    // the day they move back
  assert.equal(ilEpoch('2027-10-30', '12:00'), Date.UTC(2027, 9, 30, 9, 0));
  assert.equal(ilDay(Date.UTC(2026, 11, 31, 22, 30)), '2027-01-01'); assert.equal(ilHm(Date.UTC(2026, 11, 31, 22, 30)), '00:30');
  assert.equal(ilDay(Date.UTC(2026, 11, 31, 21, 59)), '2026-12-31'); assert.equal(ilHm(Date.UTC(2026, 11, 31, 21, 59)), '23:59');
  for (const [d, t] of [['2027-03-26', '08:15'], ['2027-10-31', '23:45'], ['2028-02-29', '00:00']]) { const ts = ilEpoch(d, t); assert.equal(ilDay(ts), d); assert.equal(ilHm(ts), t); }
});
test('dates: weekday, week start (Sunday), month end, real dates only', () => {
  assert.equal(dowOf('2027-01-13'), 3); assert.equal(dowOf('2027-01-15'), 5); assert.equal(dowOf('2027-01-16'), 6); assert.equal(dowOf('2027-01-17'), 0);
  assert.equal(weekStart('2027-01-13'), '2027-01-10'); assert.equal(weekStart('2027-01-10'), '2027-01-10'); assert.equal(weekStart('2027-01-02'), '2026-12-27');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01'); assert.equal(addDays('2028-03-01', -1), '2028-02-29');
  assert.equal(monthEnd('2027-02'), '2027-02-28'); assert.equal(monthEnd('2028-02'), '2028-02-29'); assert.equal(monthEnd('2026-12'), '2026-12-31');
  assert.equal(validDate('2027-02-30'), false); assert.equal(validDate('2027-13-01'), false); assert.equal(validDate('2027-1-1'), false); assert.equal(validDate('2028-02-29'), true);
});

/* ── §3 availability ── */
test('availability: ranges are cleaned and merged; a bad one is dropped', () => {
  assert.deepEqual(normRanges([{ from: '14:00', to: '18:00' }, { from: '9:00', to: '12:00' }, { from: '11:30', to: '13:00' }, { from: '20:00', to: '19:00' }, { from: 'x', to: '10:00' }]), [{ from: '09:00', to: '13:00' }, { from: '14:00', to: '18:00' }]);
  assert.equal(normRanges([]), null); assert.equal(normRanges('off'), null);
});
test('availability: an exception beats the weekly pattern; no rule means free', () => {
  const a = normAvail({ weekly: { 5: 'off', 3: [{ from: '10:00', to: '14:00' }], 9: 'off' }, ex: { '2027-01-15': 'on', '2027-01-13': 'off', '2027-01-20': [{ from: '16:00', to: '20:00' }], 'junk': 'off', '2027-02-30': 'off' } });
  assert.deepEqual(Object.keys(a.weekly), ['3', '5']); assert.deepEqual(Object.keys(a.ex), ['2027-01-13', '2027-01-15', '2027-01-20']);
  assert.deepEqual(availOn(a, '2027-01-13'), { state: 'off', ranges: [], source: 'exception' });        // a Wednesday with ranges, switched off for this date
  assert.deepEqual(availOn(a, '2027-01-15'), { state: 'free', ranges: [], source: 'exception' });       // a Friday (weekly off), switched on for this date
  assert.deepEqual(availOn(a, '2027-01-22'), { state: 'off', ranges: [], source: 'weekly' });
  assert.deepEqual(availOn(a, '2027-01-27'), { state: 'ranges', ranges: [{ from: '10:00', to: '14:00' }], source: 'weekly' });
  assert.equal(availOn(a, '2027-01-20').source, 'exception'); assert.equal(availOn(a, '2027-01-18').state, 'free'); assert.equal(availOn(null, '2027-01-18').state, 'free');
  assert.equal(covers(a, '2027-01-27', '10:00', '14:00'), true); assert.equal(covers(a, '2027-01-27', '09:30', '12:00'), false); assert.equal(covers(a, '2027-01-27', '12:00', '15:00'), false);
  assert.equal(covers(a, '2027-01-22', '10:00', '11:00'), false); assert.equal(covers(a, '2027-01-18', '00:00', '23:59'), true);
  assert.equal(covers(a, '2027-01-27'), true, 'an event with no hours on a day she works part of');
});
test('availability: only today and later can change; old exceptions fall away; a date goes back to the pattern', () => {
  const today = '2027-01-13';
  assert.deepEqual(planAvail({}, { date: '2027-01-12', value: 'off' }, today), { ok: false, error: 'past-date' });
  assert.deepEqual(planAvail({}, { date: '2027-02-30', value: 'off' }, today), { ok: false, error: 'bad-date' });
  assert.deepEqual(planAvail({}, { date: '2027-01-20', value: [{ from: '18:00', to: '10:00' }] }, today), { ok: false, error: 'bad-range' });
  assert.deepEqual(planAvail({}, { dow: 7, value: 'off' }, today), { ok: false, error: 'bad-day' });
  let r = planAvail({ ex: { '2026-12-01': 'off', '2027-01-10': 'off' } }, { date: today, value: 'off' }, today);
  assert.deepEqual(r.avail.ex, { '2027-01-10': 'off', '2027-01-13': 'off' }, 'a month-old exception is dropped, one from this week stays');
  r = planAvail(r.avail, { dow: 5, value: 'off' }, today); r = planAvail(r.avail, { dow: 0, value: [{ from: '10:00', to: '16:00' }] }, today);
  assert.deepEqual(r.avail.weekly, { 0: [{ from: '10:00', to: '16:00' }], 5: 'off' });
  r = planAvail(r.avail, { dow: 5, value: null }, today); assert.deepEqual(Object.keys(r.avail.weekly), ['0']);
  r = planAvail(r.avail, { date: today, value: null }, today); assert.equal(r.avail.ex[today], undefined);
});

/* ── §4 conflicts ── */
test('conflicts (rep): overlap, Shabbat, Friday afternoon, a holiday are hard; "not available" needs a yes', () => {
  const s = (date, from, to, id = 'n') => ({ kind: 'rep', id, pid: 'r1', date, from, to });
  assert.equal(shabbatClash('2027-01-16', '12:00'), true); assert.equal(shabbatClash('2027-01-15', '13:00'), false); assert.equal(shabbatClash('2027-01-15', '13:30'), true); assert.equal(shabbatClash('2027-01-14', '23:00'), false);
  assert.equal(overlaps(s('2027-01-13', '10:00', '14:00'), s('2027-01-13', '14:00', '18:00')), false, 'back to back is fine');
  assert.equal(overlaps(s('2027-01-13', '10:00', '14:00'), s('2027-01-13', '13:59', '18:00')), true); assert.equal(overlaps(s('2027-01-13', '10:00', '14:00'), s('2027-01-14', '10:00', '14:00')), false);
  const others = [s('2027-01-13', '10:00', '14:00', 'a'), { kind: 'rep', id: 'b', pid: 'r2', date: '2027-01-13', from: '12:00', to: '16:00' }];
  assert.deepEqual(conflictsOf(s('2027-01-13', '13:00', '17:00'), { others }), ['overlap']);
  assert.deepEqual(conflictsOf(s('2027-01-13', '14:00', '17:00'), { others }), [], "another rep's shift is not her clash");
  assert.deepEqual(conflictsOf(s('2027-01-13', '10:00', '14:00', 'a'), { others }), [], 'a shift does not clash with itself');
  assert.deepEqual(conflictsOf(s('2027-01-16', '10:00', '12:00')), ['shabbat']); assert.deepEqual(conflictsOf(s('2027-01-15', '09:30', '14:00')), ['shabbat']); assert.deepEqual(conflictsOf(s('2027-01-15', '09:30', '13:00')), []);
  assert.deepEqual(conflictsOf(s('2027-04-22', '10:00', '12:00')), ['holiday']);
  assert.deepEqual(conflictsOf(s('2027-01-13', '10:00', '12:00'), { avail: { ex: { '2027-01-13': 'off' } } }), ['unavailable']);
  assert.deepEqual(blocking(['unavailable']), []); assert.deepEqual(blocking(['overlap', 'unavailable', 'shabbat', 'holiday']), ['overlap', 'shabbat', 'holiday']); assert.deepEqual(HARD, ['overlap', 'shabbat', 'holiday']);
  assert.equal(shiftError(s('2027-01-13', '14:00', '10:00')), 'bad-hours'); assert.equal(shiftError(s('2027-01-13', '10:00', '10:00')), 'bad-hours'); assert.equal(shiftError(s('2027-02-30', '10:00', '12:00')), 'bad-date');
  assert.equal(shiftError(s('2027-01-13', '06:00', '19:00')), 'too-long'); assert.equal(shiftError(s('2027-01-13', '10:00', '18:00')), '');
});
test('conflicts (hostess): events are not limited by Shabbat; a second event that day and "not available" are flagged', () => {
  const h = (date, id) => ({ kind: 'hostess', id, pid: 'h1', date, from: '', to: '' });
  assert.deepEqual(conflictsOf(h('2027-01-16', 'x')), [], 'a Saturday-night event');
  assert.deepEqual(conflictsOf(h('2027-01-15', 'x')), []);
  assert.deepEqual(conflictsOf(h('2027-01-14', 'x'), { others: [h('2027-01-14', 'y')] }), ['same-day']);
  assert.deepEqual(conflictsOf(h('2027-01-14', 'x'), { avail: { weekly: { 4: 'off' } } }), ['unavailable']);
  assert.deepEqual(blocking(conflictsOf(h('2027-01-14', 'x'), { avail: { weekly: { 4: 'off' } }, others: [h('2027-01-14', 'y')] })), []);
});

/* ── §5 hours and earnings ── */
test('hours: a rep shift belongs to the month it starts in, in Israel time; the 12-hour cap; the open shift counts until now', () => {
  const H = 3600e3, newYear = Date.UTC(2026, 11, 31, 22, 0);   // 00:00 on 01/01/2027 in Israel
  const shifts = [{ in: newYear - 2 * H, out: newYear + 3 * H }, { in: newYear + H / 2, out: newYear + 4.5 * H }, { in: newYear + 30 * H, out: newYear + 50 * H }];
  const dec = repMonth(shifts, null, '2026-12'), jan = repMonth(shifts, { in: newYear + 100 * H }, '2027-01', newYear + 101.5 * H);
  assert.deepEqual([dec.shifts, dec.hours], [1, 5], 'started 22:00 on 31/12: all five hours stay in December');
  assert.deepEqual([dec.rows[0].date, dec.rows[0].from, dec.rows[0].to], ['2026-12-31', '22:00', '03:00']);
  assert.deepEqual([jan.shifts, jan.hours], [3, 4 + 12 + 1.5]);
  assert.equal(jan.rows[0].date, '2027-01-01', '22:30 UTC on 31/12 is already January in Israel'); assert.equal(jan.rows[1].capped, true); assert.equal(jan.rows[2].open, true);
  assert.equal(repMonth([], { in: newYear }, '2027-01', newYear + 40 * H).hours, 12, 'a forgotten open shift stops at 12 hours');
  assert.equal(repMonth([], { in: newYear - H }, '2027-01', newYear).shifts, 0, 'an open shift that began in December is not January');
  assert.equal(plannedHours({ from: '10:00', to: '14:30' }), 4.5); assert.equal(plannedHours({ from: '', to: '14:30' }), 0);
});
test('earnings: by the hour and by the event; "on track" adds what is still planned; no rate means nothing, and says so', () => {
  assert.deepEqual(earnings({ mode: 'hour', rate: 50 }, [{ hours: 4 }, { hours: 2.5 }], [{ hours: 5 }]), { mode: 'hour', rate: 50, earned: 325, planned: 250, on_track: 575, estimate: false, missing_rate: false });
  assert.deepEqual(earnings({ mode: 'event', rate: 400 }, [{ hours: 6 }, { hours: 0 }], [{ hours: 0 }, { hours: 0 }]), { mode: 'event', rate: 400, earned: 800, planned: 800, on_track: 1600, estimate: false, missing_rate: false });
  const est = earnings({ mode: 'hour', rate: 60 }, [], [{ hours: 0 }], { eventHours: 6 }); assert.deepEqual([est.planned, est.estimate], [360, true]);
  assert.deepEqual(earnings(null, [{ hours: 8 }], [{ hours: 8 }]), { mode: 'event', rate: 0, earned: 0, planned: 0, on_track: 0, estimate: false, missing_rate: true });
  assert.equal(earnings({ mode: 'hour', rate: 33.33 }, [{ hours: 1.5 }], []).earned, 50);
  assert.equal(stillAhead({ date: '2027-01-13', from: '12:00' }, '2027-01-13', '11:00'), true); assert.equal(stillAhead({ date: '2027-01-13', from: '10:00' }, '2027-01-13', '11:00'), false); assert.equal(stillAhead({ date: '2027-01-14', from: '08:00' }, '2027-01-13', '23:00'), true);
  assert.deepEqual(normCfg(null), { manager_sees_pay: false, event_hours: 6, shifts: { m: { from: '09:00', to: '13:00' }, n: { from: '13:00', to: '17:00' }, e: { from: '17:00', to: '21:00' } } }); assert.deepEqual(normCfg({ manager_sees_pay: 'true', event_hours: 99 }), { manager_sees_pay: false, event_hours: 16, shifts: { m: { from: '09:00', to: '13:00' }, n: { from: '13:00', to: '17:00' }, e: { from: '17:00', to: '21:00' } } });   /* 29/12 crewcfg also holds the hours of the three call-centre shifts */
});

/* ── §6 the route, against a fake KV ── */
function kv(init = {}) { const m = new Map(Object.entries(init)), meta = new Map(); return { m, meta,
  get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v, o) => { m.set(k, v); if (o && o.metadata) meta.set(k, o.metadata); else meta.delete(k); }, delete: async k => { m.delete(k); meta.delete(k); },
  getWithMetadata: async k => (m.has(k) ? { value: m.get(k), metadata: meta.get(k) || null } : { value: null, metadata: null }),
  list: async ({ prefix }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name, metadata: meta.get(name) })), list_complete: true }) }; }
const DANA = '972500000011', MAYA = '972500000012', HILA = '972500000021', SHIR = '972500000022';   // two reps, two hostesses
const SID_H = 'a'.repeat(24), SID_S = 'b'.repeat(24), OWNER = 'richardtomskiy@gmail.com', MANAGER = 'shalevdrix3@gmail.com';
const NOW = ilEpoch('2027-01-13', '11:00');   // a Wednesday
const J = JSON.stringify;
function world(extra = {}) {
  return kv({
    ['user:' + OWNER]: J({ email: OWNER, name: 'ריצארד', role: 'owner', pages: 'all', layers: 'all', active: true }),
    ['user:' + MANAGER]: J({ email: MANAGER, name: 'שלו', role: 'staff', pages: 'all', layers: 'all', active: true }),
    'user:dana@x.co': J({ email: 'dana@x.co', name: 'דנה', role: 'staff', pages: ['sales'], layers: [], active: true }),
    'user:maya@x.co': J({ email: 'maya@x.co', name: 'מאיה', role: 'staff', pages: ['sales'], layers: [], active: true }),
    'user:noa@x.co': J({ email: 'noa@x.co', name: 'נועה', role: 'staff', pages: ['journal'], layers: [], active: true }),
    'user:gone@x.co': J({ email: 'gone@x.co', name: 'עזבה', role: 'staff', pages: 'all', layers: [], active: false }),
    ['caller:' + DANA]: J({ name: 'דנה', email: 'dana@x.co', active: true }), ['caller:' + MAYA]: J({ name: 'מאיה', email: 'maya@x.co', active: true }),
    ['staff:' + HILA]: J({ name: 'הילה', role: 'hostess', g: 'f', sid: SID_H }), ['staffsid:' + SID_H]: HILA,
    ['staff:' + SHIR]: J({ name: 'שיר', role: 'hostess', g: 'f', sid: SID_S }), ['staffsid:' + SID_S]: SHIR,
    ...extra });
}
/* as the worker sees it after authGate: a signed-in person arrives with the real admin key and x-ishur-user */
async function call(store, who, body = {}) {
  const headers = { 'Content-Type': 'application/json' }, b = { ...body };
  if (who && who.includes('@')) { headers['x-ishur-user'] = who; b.admin_key = 'k'; } else if (who === 'key') b.admin_key = 'k'; else if (who) b.s = who;
  const r = await crewRoute(new Request('https://x/api/crew', { method: 'POST', headers, body: J(b) }), { RATE: store, ADMIN_KEY: 'k' }, '', { now: NOW });
  const text = await r.text(); return { status: r.status, text, j: JSON.parse(text) };
}

test('route: who is asking is decided by the channel — link = hostess, Google = owner / manager / rep, anyone else is out', async () => {
  const st = world();
  const role = async (who, body) => { const r = await call(st, who, body); return r.status === 200 ? r.j.me.role : r.status + ':' + r.j.error; };
  assert.equal(await role(OWNER), 'owner'); assert.equal(await role(MANAGER), 'manager'); assert.equal(await role('dana@x.co'), 'rep'); assert.equal(await role(SID_H), 'hostess');
  assert.equal(await role('key'), 'owner', 'the admin key with no signed-in user (a script, an admin phone session)');
  assert.equal(await role('noa@x.co'), '403:no-access', 'signed in, but neither a lead nor a rep'); assert.equal(await role('gone@x.co'), '403:no-access', 'an inactive user');
  assert.equal(await role(null), '403:no-access'); assert.equal(await role('c'.repeat(24)), '403:no-access', 'an unknown link');
  assert.equal(await role(OWNER, { s: SID_H }), 'hostess', 'a link always means hostess scope, whoever holds it');
  assert.equal(await role(OWNER, { s: 'zz' }), '403:no-access', 'a bad link never falls back to the admin key');
  const r = await crewRoute(new Request('https://x/api/crew', { method: 'POST', headers: { 'x-ishur-user': OWNER }, body: J({ admin_key: 'wrong' }) }), { RATE: st, ADMIN_KEY: 'k' }, '', {});
  assert.equal(r.status, 403, 'x-ishur-user without the key is nothing');
  const me = (await call(st, 'dana@x.co')).j.me; assert.deepEqual([me.pid, me.name, me.screens], ['r' + DANA, 'דנה', ['week', 'avail', 'hours']]);
  await st.put('caller:' + DANA, J({ name: 'דנה', email: 'dana@x.co', active: false })); assert.equal(await role('dana@x.co'), '403:no-access', 'a rep switched off');
});
test('route: every action is checked server-side for every role (the matrix of the route itself)', async () => {
  /* what each role may call at all; 200 = allowed (the answer may still be ok:false for bad input), 403 = refused */
  const ALLOW = { 'pay-mark': ['owner'] /* 29/12; the manager only while the owner's pay switch is on (tested below) */, read: ['owner', 'manager', 'rep', 'hostess'], 'avail-set': ['owner', 'manager', 'rep', 'hostess'], clock: ['rep'], 'shift-set': ['owner', 'manager'], 'shift-del': ['owner', 'manager'], 'plan-build': ['owner', 'manager'], 'plan-save': ['owner', 'manager'], 'cal-link': ['owner', 'manager', 'rep', 'hostess'], 'host-assign': ['owner', 'manager'], 'host-plan': ['owner', 'manager'], 'host-plan-save': ['owner', 'manager'], fix: ['owner', 'manager'], 'rate-set': ['owner'], 'cfg-set': ['owner'] };
  assert.deepEqual([...ROUTE_ACTIONS].sort(), Object.keys(ALLOW).sort());
  const WHO = { owner: OWNER, manager: MANAGER, rep: 'dana@x.co', hostess: SID_H };
  for (const action of ROUTE_ACTIONS) for (const role of ROLES) {
    const r = await call(world(), WHO[role], { action, pid: 'r' + MAYA, on: true, patch: { dow: 1, value: 'off' } });
    assert.equal(r.status, ALLOW[action].includes(role) ? 200 : 403, `${role} → ${action}`);
  }
  const views = { week: ROLES, avail: ROLES, hours: ROLES, calendar: ['owner', 'manager'], attend: ['owner', 'manager'], team: ['owner', 'manager'], settings: ['owner'], nope: [] };
  for (const [view, ok] of Object.entries(views)) for (const role of ROLES) assert.equal((await call(world(), WHO[role], { action: 'read', view, pid: 'r' + MAYA })).status, ok.includes(role) ? 200 : 403, `${role} → view ${view}`);
  assert.deepEqual([(await call(world(), OWNER, { action: 'delete-all' })).status, (await call(world(), OWNER, { action: 'constructor' })).j.error], [400, 'unknown-action']);
});
test('route: "her own" comes from who she is — a rep or a hostess naming someone else still gets, and changes, only her own', async () => {
  const st = world({ ['crewpay:' + DANA]: J({ mode: 'hour', rate: 45 }), ['crewpay:' + MAYA]: J({ mode: 'hour', rate: 70 }), ['crewavail:r' + MAYA]: J({ weekly: { 2: 'off' } }) });
  let r = await call(st, 'dana@x.co', { action: 'read', view: 'avail', pid: 'r' + MAYA }); assert.equal(r.j.pid, 'r' + DANA); assert.deepEqual(r.j.avail.weekly, {});
  r = await call(st, 'dana@x.co', { action: 'avail-set', pid: 'r' + MAYA, patch: { dow: 4, value: 'off' } }); assert.equal(r.j.pid, 'r' + DANA);
  assert.deepEqual(JSON.parse(st.m.get('crewavail:r' + MAYA)).weekly, { 2: 'off' }, "Maya's record is untouched"); assert.deepEqual(JSON.parse(st.m.get('crewavail:r' + DANA)).weekly, { 4: 'off' });
  r = await call(st, 'dana@x.co', { action: 'read', view: 'hours', pid: 'r' + MAYA }); assert.equal(r.j.mine.pid, 'r' + DANA); assert.equal(r.j.mine.pay.rate, 45); assert.equal(r.j.people, undefined); assert.ok(!r.text.includes('70'), "no trace of Maya's rate");
  r = await call(st, SID_H, { action: 'read', view: 'hours', pid: 'h' + SHIR }); assert.equal(r.j.mine.pid, 'h' + HILA);
  r = await call(st, SID_H, { action: 'avail-set', pid: 'h' + SHIR, patch: { date: '2027-01-20', value: 'off' } }); assert.equal(r.j.pid, 'h' + HILA);
  assert.deepEqual(JSON.parse(st.m.get('hostunavail:' + HILA)), ['2027-01-20']); assert.equal(st.m.get('hostunavail:' + SHIR), undefined);
  r = await call(st, 'dana@x.co', { action: 'read', view: 'week' }); assert.equal(r.j.people, undefined, 'a rep gets no team list');
});
test('route: availability — weekly pattern and exceptions; a hostess day off lands in the key the hostess screen uses; past dates refused', async () => {
  const st = world({ ['hostunavail:' + HILA]: J(['2027-01-18']) });
  let r = await call(st, SID_H, { action: 'read', view: 'avail' }); assert.deepEqual(r.j.avail.ex, { '2027-01-18': 'off' }, 'what calendar.html marked shows here');
  r = await call(st, SID_H, { action: 'avail-set', patch: { date: '2027-01-12', value: 'off' } }); assert.deepEqual(r.j, { ok: false, error: 'past-date' });
  await call(st, SID_H, { action: 'avail-set', patch: { date: '2027-01-21', value: 'off' } });
  await call(st, SID_H, { action: 'avail-set', patch: { date: '2027-01-22', value: [{ from: '18:00', to: '23:30' }] } });
  await call(st, SID_H, { action: 'avail-set', patch: { dow: 6, value: 'off' } });
  assert.deepEqual(JSON.parse(st.m.get('hostunavail:' + HILA)), ['2027-01-18', '2027-01-21']);
  assert.deepEqual(JSON.parse(st.m.get('crewavail:h' + HILA)), { weekly: { 6: 'off' }, ex: { '2027-01-22': [{ from: '18:00', to: '23:30' }] } });
  await call(st, SID_H, { action: 'avail-set', patch: { date: '2027-01-18', value: null } });
  await call(st, SID_H, { action: 'avail-set', patch: { date: '2027-01-23', value: 'on' } });   // a Saturday she can work after all
  assert.deepEqual(JSON.parse(st.m.get('hostunavail:' + HILA)), ['2027-01-21']);
  r = await call(st, SID_H, { action: 'read', view: 'avail' }); assert.deepEqual(r.j.avail, { weekly: { 6: 'off' }, ex: { '2027-01-21': 'off', '2027-01-22': [{ from: '18:00', to: '23:30' }], '2027-01-23': 'on' } });
  r = await call(st, MANAGER, { action: 'avail-set', pid: 'r' + DANA, patch: { dow: 0, value: [{ from: '10:00', to: '15:00' }] } }); assert.equal(r.j.ok, true);
  r = await call(st, MANAGER, { action: 'avail-set', pid: 'r972500009999', patch: { dow: 0, value: 'off' } }); assert.equal(r.status, 403, 'not a person on the team');
});
test('route: planning a rep shift — saved, clash refused, "not available" asks first, Shabbat and past dates never', async () => {
  const st = world({ ['crewavail:r' + DANA]: J({ ex: { '2027-01-19': 'off' } }) });
  const set = (who, b) => call(st, who, { action: 'shift-set', pid: 'r' + DANA, ...b });
  let r = await set(MANAGER, { date: '2027-01-14', from: '10:00', to: '14:00', note: 'לידים <b>' }); assert.equal(r.j.ok, true); assert.equal(r.j.shift.note, 'לידים b'); const id = r.j.shift.id;
  r = await set(OWNER, { date: '2027-01-14', from: '13:00', to: '16:00' }); assert.deepEqual([r.j.error, r.j.conflicts], ['conflict', ['overlap']]);
  r = await set(OWNER, { date: '2027-01-14', from: '13:00', to: '16:00', force: true }); assert.equal(r.j.error, 'conflict', '"anyway" does not get past a hard clash');
  r = await set(OWNER, { date: '2027-01-14', from: '14:00', to: '16:00' }); assert.equal(r.j.ok, true);
  r = await set(OWNER, { pid: 'r' + MAYA, date: '2027-01-14', from: '10:00', to: '14:00' }); assert.equal(r.j.ok, true, 'another rep, the same hours');
  r = await set(MANAGER, { date: '2027-01-19', from: '10:00', to: '12:00' }); assert.deepEqual([r.j.error, r.j.conflicts], ['confirm', ['unavailable']]);
  r = await set(MANAGER, { date: '2027-01-19', from: '10:00', to: '12:00', force: true }); assert.equal(r.j.ok, true); assert.deepEqual(r.j.shift.flags, ['unavailable']);
  for (const [b, err] of [[{ date: '2027-01-16', from: '10:00', to: '12:00', force: true }, 'conflict'], [{ date: '2027-01-15', from: '10:00', to: '15:00', force: true }, 'conflict'], [{ date: '2027-01-12', from: '10:00', to: '12:00' }, 'past-date'],
    [{ date: '2027-01-20', from: '12:00', to: '10:00' }, 'bad-hours'], [{ pid: 'h' + HILA, date: '2027-01-20', from: '10:00', to: '12:00' }, 'unknown-person'], [{ pid: 'r972500009999', date: '2027-01-20', from: '10:00', to: '12:00' }, 'unknown-person']])
    assert.equal((await set(OWNER, b)).j.error, err, J(b));
  assert.equal(JSON.parse(st.m.get('crewshift:2027-01')).length, 4);
  r = await call(st, MANAGER, { action: 'read', view: 'calendar', from: '2027-01-10', to: '2027-01-23' });
  assert.equal(r.j.days.length, 14); assert.equal(r.j.shifts.length, 4); assert.deepEqual(r.j.shifts.find(s => s.date === '2027-01-19').flags, ['unavailable']);
  assert.deepEqual(r.j.avail['r' + DANA], { '2027-01-19': { state: 'off', ranges: [] } }); assert.equal(r.j.days.find(d => d.date === '2027-01-16').rep_closed, true);
  r = await call(st, 'dana@x.co', { action: 'read', view: 'week' }); assert.deepEqual(r.j.shifts.map(s => [s.date, s.from, s.to]), [['2027-01-14', '10:00', '14:00'], ['2027-01-14', '14:00', '16:00'], ['2027-01-19', '10:00', '12:00']], 'her week: her shifts only');
  r = await call(st, MANAGER, { action: 'shift-del', id, date: '2027-01-14' }); assert.equal(r.j.removed, 1); assert.equal(JSON.parse(st.m.get('crewshift:2027-01')).length, 3);
  assert.equal((await call(st, MANAGER, { action: 'shift-del', id: 'x', date: '2027-01-14' })).j.error, 'bad-input');
});
test('route: a hostess on an event — the same keys as the hostess screen, a second event that day asks first, she sees only her own', async () => {
  const st = world();
  const asg = (b) => call(st, MANAGER, { action: 'host-assign', pid: 'h' + HILA, tok8: 'aaaaaaaa', date: '2027-01-21', name: 'חתונת כהן', city: 'אשדוד', ...b });
  let r = await asg({}); assert.deepEqual(r.j.assigned, [HILA]);
  assert.deepEqual(JSON.parse(st.m.get('hostassign:aaaaaaaa')), [HILA]); assert.equal(JSON.parse(st.m.get('hostshift:aaaaaaaa:' + HILA)).date, '2027-01-21'); assert.deepEqual(JSON.parse(st.m.get('hostshiftidx')), ['aaaaaaaa:' + HILA]);
  r = await asg({ tok8: 'bbbbbbbb', name: 'בר מצווה' }); assert.deepEqual([r.j.error, r.j.conflicts], ['confirm', ['same-day']]); assert.equal(st.m.get('hostassign:bbbbbbbb'), undefined);
  r = await asg({ tok8: 'bbbbbbbb', name: 'בר מצווה', force: true }); assert.equal(r.j.ok, true);
  r = await asg({ pid: 'h' + SHIR, tok8: 'cccccccc', date: '2027-01-23', name: 'מוצ״ש' }); assert.equal(r.j.ok, true, 'a Saturday-night event is not blocked');
  await call(st, SID_S, { action: 'avail-set', patch: { date: '2027-01-28', value: 'off' } });
  r = await asg({ pid: 'h' + SHIR, tok8: 'dddddddd', date: '2027-01-28' }); assert.deepEqual(r.j.conflicts, ['unavailable']);
  for (const [b, err] of [[{ pid: 'r' + DANA }, 'bad-input'], [{ tok8: 'XYZ' }, 'bad-input'], [{ date: '2027-02-30' }, 'bad-input'], [{ pid: 'h972500009999' }, 'unknown-person']]) assert.equal((await asg(b)).j.error, err);
  r = await call(st, SID_H, { action: 'read', view: 'week' }); assert.deepEqual(r.j.shifts.map(s => s.name).sort(), ['בר מצווה', 'חתונת כהן']); assert.ok(!r.text.includes('מוצ״ש'));
  r = await asg({ tok8: 'bbbbbbbb', on: false }); assert.deepEqual(r.j.assigned, []); assert.equal(st.m.get('hostassign:bbbbbbbb'), undefined); assert.equal(st.m.get('hostshift:bbbbbbbb:' + HILA), undefined);
});
test('route: a rep clocks in and out from her screen; the hours and what she earned show at once, on track adds the planned shifts', async () => {
  const st = world({ ['crewpay:' + DANA]: J({ mode: 'hour', rate: 50 }), 'crewshift:2027-01': J([{ id: 'a'.repeat(12), pid: 'r' + DANA, date: '2027-01-13', from: '09:00', to: '10:00' }, { id: 'b'.repeat(12), pid: 'r' + DANA, date: '2027-01-13', from: '16:00', to: '18:00' }, { id: 'c'.repeat(12), pid: 'r' + DANA, date: '2027-01-31', from: '10:00', to: '14:00' }, { id: 'd'.repeat(12), pid: 'r' + MAYA, date: '2027-01-20', from: '10:00', to: '20:00' }]),
    'crewshift:2027-02': J([{ id: 'e'.repeat(12), pid: 'r' + DANA, date: '2027-02-01', from: '10:00', to: '14:00' }]) });
  const at = (hm, body, who = 'dana@x.co') => crewRoute(new Request('https://x/api/crew', { method: 'POST', headers: { 'x-ishur-user': who }, body: J({ admin_key: 'k', ...body }) }), { RATE: st, ADMIN_KEY: 'k' }, '', { now: ilEpoch('2027-01-13', hm) }).then(r => r.json());
  let j = await at('11:00', { action: 'clock', on: true }); assert.equal(j.on_shift.since, ilEpoch('2027-01-13', '11:00'));
  j = await at('11:30', { action: 'clock', on: true }); assert.equal(j.on_shift.since, ilEpoch('2027-01-13', '11:00'), 'a second tap does not restart the shift');
  j = await at('12:00', { action: 'read', view: 'week' }); assert.equal(j.on_shift.since, ilEpoch('2027-01-13', '11:00'));
  j = await at('12:00', { action: 'read', view: 'hours' }); assert.deepEqual([j.mine.hours, j.mine.rows[0].open, j.mine.pay.earned], [1, true, 50]);
  j = await at('13:30', { action: 'clock', on: false }); assert.deepEqual([j.on_shift, j.closed.hours], [null, 2.5]);
  j = await at('13:30', { action: 'clock', on: false }); assert.deepEqual([j.on_shift, j.closed], [null, null]);
  j = await at('14:00', { action: 'read', view: 'hours' });
  assert.deepEqual([j.mine.hours, j.mine.shifts, j.mine.rows[0].from, j.mine.rows[0].to], [2.5, 1, '11:00', '13:30']);
  assert.deepEqual(j.mine.pay, { mode: 'hour', rate: 50, earned: 125, planned: 300, on_track: 425, estimate: false, missing_rate: false }, 'planned = today 16–18 and 31/01 (6 h); this morning and February are not in it');
  j = await at('14:00', { action: 'read', view: 'hours', month: '2027-02' }); assert.deepEqual([j.mine.hours, j.mine.pay.planned], [0, 200]);
  j = await at('14:00', { action: 'clock', on: true }, SID_H ? MANAGER : ''); assert.equal(j.error, 'not-allowed', 'a manager has no clock of her own here');
});
test('route: the manager corrects hours with a reason, and it is written down; a rep and a hostess cannot', async () => {
  const st = world({ ['crewpay:' + DANA]: J({ mode: 'hour', rate: 50 }), ['hostpay:' + HILA]: J({ mode: 'hour', rate: 60 }) });
  const tin = ilEpoch('2027-01-11', '10:00'); await st.put(`callshiftlog:2027-01:${DANA}:${tin}`, '1', { metadata: { in: tin, out: tin + 12 * 3600e3, by: 'auto' } });
  let r = await call(st, MANAGER, { action: 'fix', pid: 'r' + DANA, in_ts: tin, date: '2027-01-11', in: '10:00', out: '15:30' }); assert.equal(r.j.error, 'reason-required');
  assert.ok(st.m.has(`callshiftlog:2027-01:${DANA}:${tin}`), 'nothing changed without a reason');
  r = await call(st, MANAGER, { action: 'fix', pid: 'r' + DANA, in_ts: tin, date: '2027-01-11', in: '10:00', out: '15:30', reason: 'שכחה לצאת מהמשמרת' });
  assert.deepEqual([r.j.ok, r.j.fixed.hours, r.j.person.hours, r.j.person.rows.length], [true, 5.5, 5.5, 1]); assert.equal(r.j.person.pay, undefined, 'the manager gets the hours, not the money');
  assert.deepEqual(st.meta.get(`callshiftlog:2027-01:${DANA}:${tin}`), { in: tin, out: ilEpoch('2027-01-11', '15:30'), by: 'fix:' + MANAGER });
  r = await call(st, MANAGER, { action: 'fix', pid: 'r' + DANA, date: '2027-01-12', in: '09:00', out: '11:00', reason: 'משמרת שלא דווחה' }); assert.equal(r.j.person.hours, 7.5, 'a shift she forgot to report is added');
  r = await call(st, MANAGER, { action: 'fix', pid: 'r' + DANA, in_ts: ilEpoch('2027-01-12', '09:00'), remove: true, reason: 'נרשמה בטעות' }); assert.deepEqual([r.j.fixed.removed, r.j.person.hours], [true, 5.5]);
  for (const [b, err] of [[{ date: '2027-01-14', in: '09:00', out: '11:00' }, 'future'], [{ date: '2027-01-12', in: '11:00', out: '09:00' }, 'bad-hours'], [{ in_ts: 12345, date: '2027-01-12', in: '09:00', out: '11:00' }, 'unknown-shift'], [{ pid: 'r972500009999', date: '2027-01-12', in: '09:00', out: '11:00' }, 'unknown-person']])
    assert.equal((await call(st, MANAGER, { action: 'fix', pid: 'r' + DANA, reason: 'בדיקה', ...b })).j.error, err, J(b));
  const log = JSON.parse(st.m.get('crewaudit:2027-01')); assert.equal(log.length, 3);
  assert.deepEqual(log[0], { at: new Date(NOW).toISOString(), by: MANAGER, pid: 'r' + DANA, date: '2027-01-11', was: { in: '10:00', out: '22:00' }, now: { in: '10:00', out: '15:30' }, reason: 'שכחה לצאת מהמשמרת' });
  assert.deepEqual([log[1].was, log[2].now], [null, null]);
  /* a hostess shift: the hand correction of hostess-pay.js, with the same audit line */
  await call(st, MANAGER, { action: 'host-assign', pid: 'h' + HILA, tok8: 'aaaaaaaa', date: '2027-01-10', name: 'חתונה' });
  r = await call(st, OWNER, { action: 'fix', pid: 'h' + HILA, tok8: 'aaaaaaaa', in: '18:00', out: '00:30', reason: 'לא דיווחה עזיבה' });
  assert.deepEqual([r.j.fixed.hours, r.j.person.hours, r.j.person.pay.earned], [6.5, 6.5, 390]); assert.equal(JSON.parse(st.m.get('hostshift:aaaaaaaa:' + HILA)).out, '00:30');
  assert.equal((await call(st, OWNER, { action: 'fix', pid: 'h' + HILA, tok8: 'ffffffff', in: '18:00', out: '23:00', reason: 'אין משמרת כזאת' })).j.error, 'unknown-shift');
  r = await call(st, 'dana@x.co', { action: 'read', view: 'hours' }); assert.deepEqual(r.j.audit.map(a => a.reason), ['שכחה לצאת מהמשמרת', 'משמרת שלא דווחה', 'נרשמה בטעות']); assert.ok(!r.text.includes(MANAGER), 'she sees what changed, not who');
  r = await call(st, SID_H, { action: 'read', view: 'hours' }); assert.deepEqual(r.j.audit.map(a => a.reason), ['לא דיווחה עזיבה']);
  assert.equal((await call(st, 'dana@x.co', { action: 'fix', pid: 'r' + DANA, date: '2027-01-12', in: '09:00', out: '19:00', reason: 'עוד שעות' })).status, 403);
  assert.equal((await call(st, SID_H, { action: 'fix', pid: 'h' + HILA, tok8: 'aaaaaaaa', in: '10:00', out: '23:00', reason: 'עוד שעות' })).status, 403);
});
test('route: money — the owner sets rates and sees all; the manager sees hours and no amounts unless the owner allows it; staff see only their own', async () => {
  const st = world();
  assert.equal((await call(st, MANAGER, { action: 'rate-set', pid: 'r' + DANA, mode: 'hour', rate: 55 })).status, 403);
  assert.equal((await call(st, 'dana@x.co', { action: 'rate-set', pid: 'r' + DANA, mode: 'hour', rate: 500 })).status, 403);
  assert.equal((await call(st, SID_H, { action: 'rate-set', pid: 'h' + HILA, mode: 'event', rate: 5000 })).status, 403);
  assert.equal((await call(st, MANAGER, { action: 'cfg-set', cfg: { manager_sees_pay: true } })).status, 403, 'the manager cannot give herself the money view');
  assert.equal(st.m.get('crewpay:' + DANA), undefined); assert.equal(st.m.get('crewcfg'), undefined);
  let r = await call(st, OWNER, { action: 'rate-set', pid: 'r' + DANA, mode: 'hour', rate: 55 }); assert.deepEqual(r.j.pay, { mode: 'hour', rate: 55 });
  r = await call(st, OWNER, { action: 'rate-set', pid: 'h' + HILA, mode: 'event', rate: 450 }); assert.deepEqual(JSON.parse(st.m.get('hostpay:' + HILA)), { mode: 'event', rate: 450 }, 'a hostess rate is the one the pay screen already uses');
  assert.equal((await call(st, OWNER, { action: 'rate-set', pid: 'r972500009999', mode: 'hour', rate: 55 })).j.error, 'unknown-person');
  await call(st, OWNER, { action: 'host-assign', pid: 'h' + HILA, tok8: 'aaaaaaaa', date: '2027-01-10', name: 'חתונה' }); await call(st, OWNER, { action: 'host-assign', pid: 'h' + HILA, tok8: 'bbbbbbbb', date: '2027-01-28', name: 'בר מצווה' });
  const tin = ilEpoch('2027-01-11', '10:00'); await st.put(`callshiftlog:2027-01:${DANA}:${tin}`, '1', { metadata: { in: tin, out: tin + 4 * 3600e3, by: 'dana@x.co' } });
  const moneyKeys = /"(pay|rate|earned|on_track|planned|amount|mode)"/;
  for (const view of ['hours', 'team', 'calendar', 'week']) { r = await call(st, MANAGER, { action: 'read', view }); assert.equal(r.status, 200); assert.ok(!moneyKeys.test(r.text), `manager, ${view}: ${(moneyKeys.exec(r.text) || [])[0]}`); assert.ok(!/\b(55|450|220|900)\b/.test(r.text), `manager, ${view}: an amount leaked`); }
  r = await call(st, MANAGER, { action: 'read', view: 'hours' }); assert.deepEqual(r.j.people.map(p => [p.name, p.hours]), [['דנה', 4], ['הילה', 0], ['מאיה', 0], ['שיר', 0]]); assert.equal(r.j.sees_pay, false);
  r = await call(st, OWNER, { action: 'read', view: 'hours' }); assert.equal(r.j.sees_pay, true);
  assert.deepEqual(r.j.people.find(p => p.pid === 'r' + DANA).pay, { mode: 'hour', rate: 55, earned: 220, planned: 0, on_track: 220, estimate: false, missing_rate: false });
  assert.deepEqual(r.j.people.find(p => p.pid === 'h' + HILA).pay, { mode: 'event', rate: 450, earned: 450, planned: 450, on_track: 900, estimate: false, missing_rate: false }, 'one event done, one ahead');
  assert.equal(r.j.people.find(p => p.pid === 'r' + MAYA).pay.missing_rate, true);
  r = await call(st, OWNER, { action: 'read', view: 'team' }); assert.deepEqual(r.j.pay['r' + DANA], { mode: 'hour', rate: 55 });
  r = await call(st, SID_H, { action: 'read', view: 'hours' }); assert.equal(r.j.mine.pay.on_track, 900); assert.ok(!r.text.includes('דנה') && !/\b55\b/.test(r.text), 'a hostess sees nobody else');
  r = await call(st, SID_S, { action: 'read', view: 'hours' }); assert.deepEqual([r.j.mine.hours, r.j.mine.pay.missing_rate], [0, true]); assert.ok(!/\b450\b/.test(r.text));
  assert.equal((await call(st, MANAGER, { action: 'read', view: 'settings' })).status, 403);
  r = await call(st, OWNER, { action: 'cfg-set', cfg: { manager_sees_pay: true, event_hours: 7, junk: 1 } }); assert.deepEqual(r.j.cfg, { manager_sees_pay: true, event_hours: 7, shifts: { m: { from: '09:00', to: '13:00' }, n: { from: '13:00', to: '17:00' }, e: { from: '17:00', to: '21:00' } } });
  r = await call(st, MANAGER, { action: 'read', view: 'hours' }); assert.equal(r.j.sees_pay, true); assert.equal(r.j.people.find(p => p.pid === 'r' + DANA).pay.earned, 220);
  assert.ok(r.j.me.can.includes('pay.all') && !r.j.me.can.includes('pay.rates'));
  assert.equal((await call(st, MANAGER, { action: 'rate-set', pid: 'r' + DANA, mode: 'hour', rate: 99 })).status, 403, 'seeing is not setting');
});
test('route: a hostess paid by the hour — an event still ahead is priced as an estimate; the page open is not written to the action log', async () => {
  const st = world({ ['hostpay:' + HILA]: J({ mode: 'hour', rate: 60 }) });
  await call(st, OWNER, { action: 'host-assign', pid: 'h' + HILA, tok8: 'aaaaaaaa', date: '2027-01-28', name: 'חתונה' });
  const r = await call(st, SID_H, { action: 'read', view: 'hours' }); assert.deepEqual([r.j.mine.pay.planned, r.j.mine.pay.estimate, r.j.mine.rows[0].ahead], [360, true, true]);
  assert.equal(quietRead('/api/crew', { action: 'read', view: 'hours' }), true); assert.equal(quietRead('/api/crew', {}), true);
  for (const a of ROUTE_ACTIONS.filter(x => x !== 'read')) assert.equal(quietRead('/api/crew', { action: a }), false, a + ' is a change and is logged');
  const bad = await crewRoute(new Request('https://x/api/crew', { method: 'POST', body: 'not json' }), { RATE: st, ADMIN_KEY: 'k' }, '', {}); assert.equal(bad.status, 400);
  assert.equal((await crewRoute(new Request('https://x/api/crew', { method: 'POST', body: '[]' }), { RATE: st, ADMIN_KEY: 'k' }, '', {})).status, 400);
  assert.equal((await crewRoute(new Request('https://x/api/crew', { method: 'POST', body: '{}' }), { ADMIN_KEY: 'k' }, '', {})).status, 503);
});
test('route: a refused correction changes nothing — the stored shift is still there', async () => {
  const st = world(); const tin = ilEpoch('2027-01-11', '10:00'), k = `callshiftlog:2027-01:${DANA}:${tin}`; await st.put(k, '1', { metadata: { in: tin, out: tin + 5 * 3600e3, by: 'dana@x.co' } });
  for (const [b, err] of [[{ date: '2027-01-11', in: '15:00', out: '10:00' }, 'bad-hours'], [{ date: '2027-01-20', in: '10:00', out: '12:00' }, 'future'], [{ date: 'x', in: '10:00', out: '12:00' }, 'bad-date'], [{ date: '2027-01-11', in: '02:00', out: '23:00' }, 'too-long']]) {
    assert.equal((await call(st, MANAGER, { action: 'fix', pid: 'r' + DANA, in_ts: tin, reason: 'בדיקה', ...b })).j.error, err);
    assert.deepEqual(st.meta.get(k), { in: tin, out: tin + 5 * 3600e3, by: 'dana@x.co' }, err);
  }
  assert.equal(st.m.get('crewaudit:2027-01'), undefined, 'and nothing was written to the audit list');
  assert.equal((await call(st, MANAGER, { action: 'fix', pid: 'r' + DANA, remove: true, reason: 'בדיקה' })).j.error, 'bad-input');
});

/* ── §7 the wiring: the same route through the worker's own fetch (authGate, then the line in index.js) ── */
test('wiring: POST /api/crew through the worker — a staff link is a hostess, a Google session is the role of that person, a forged x-ishur-user is dropped, no credentials is out', async () => {
  const { default: worker } = await import('../index.js'); const { createSession } = await import('../auth.js');
  const env = { ADMIN_KEY: 'k', RATE: world() }, ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
  const post = async (body, headers = {}) => { const r = await worker.fetch(new Request('https://go.ishur.io/api/crew', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://ishur.io', ...headers }, body: J(body) }), env, ctx);
    let j = {}; try { j = await r.json(); } catch {} return { status: r.status, j }; };
  const link = await post({ s: SID_H }); assert.equal(link.status, 200); assert.equal(link.j.me.role, 'hostess');
  for (const [email, role] of [[OWNER, 'owner'], [MANAGER, 'manager'], ['dana@x.co', 'rep']]) {
    const r = await post({ session: await createSession(env, email) }); assert.equal(r.status, 200, email); assert.equal(r.j.me.role, role, email);
  }
  assert.equal((await post({})).status, 403, 'nobody');
  assert.equal((await post({ s: 'f'.repeat(24) })).status, 403, 'an unknown link');
  const forged = await post({ s: SID_H }, { 'x-ishur-user': OWNER }); assert.equal(forged.j.me && forged.j.me.role, 'hostess', 'a header sent by the client never makes an owner');
  assert.equal((await post({}, { 'x-ishur-user': OWNER })).status, 403);
  const noPage = await post({ session: await createSession(env, 'noa@x.co') }); assert.equal(noPage.status, 403, 'signed in, but not on the staff list');
});

/* ── 05/12 the automatic week plan ── */
import { buildPlan as _bp, normSlots as _ns, normWeights as _nw } from '../crew.js';
test('auto plan: every slot of a working day is covered, Saturday and a holiday get nothing, Friday stops at 13:00', () => {
  const people = [{ pid: 'r972500000001', name: 'אביב' }, { pid: 'r972500000002', name: 'בר' }];
  const dates = ['2026-12-06', '2026-12-07', '2026-12-10', '2026-12-11', '2026-12-12'];   /* Sun, Mon, Thu, Fri, Sat */
  const r = _bp({ dates, slots: [{ from: '10:00', to: '15:00', count: 1 }, { from: '15:00', to: '20:30', count: 1 }], people, avail: {}, isHoliday: d => d === '2026-12-10' });
  assert.equal(r.shifts.filter(s => s.date === '2026-12-12' || s.date === '2026-12-10').length, 0);
  assert.deepEqual(r.shifts.filter(s => s.date === '2026-12-11').map(s => s.from + '-' + s.to), ['10:00-13:00']);
  assert.equal(r.shifts.filter(s => s.date === '2026-12-06').length, 2); assert.equal(r.gaps.length, 0);
  for (const a of r.shifts) for (const b of r.shifts) if (a !== b && a.pid === b.pid && a.date === b.date) assert.ok(!(a.from < b.to && b.from < a.to), 'nobody is in two places');
});
test('auto plan: an unavailable person is never proposed, a slot nobody can take is reported as missing', () => {
  const people = [{ pid: 'r972500000001', name: 'אביב' }, { pid: 'r972500000002', name: 'בר' }];
  const avail = { r972500000001: { weekly: {}, ex: { '2026-12-06': 'off' } }, r972500000002: { weekly: {}, ex: { '2026-12-06': [{ from: '10:00', to: '15:00' }] } } };
  const r = _bp({ dates: ['2026-12-06'], slots: [{ from: '10:00', to: '15:00', count: 1 }, { from: '15:00', to: '20:30', count: 1 }], people, avail, isHoliday: () => false });
  assert.deepEqual(r.shifts.map(s => s.pid + ' ' + s.from), ['r972500000002 10:00']);
  assert.deepEqual(r.gaps, [{ date: '2026-12-06', from: '15:00', to: '20:30', missing: 1 }]);
});
test('auto plan: priority 3 gets about three times the hours of priority 1; existing shifts count and are not doubled', () => {
  const people = [{ pid: 'r972500000001', name: 'אביב' }, { pid: 'r972500000002', name: 'בר' }];
  const dates = ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09'];
  const r = _bp({ dates, slots: [{ from: '10:00', to: '15:00', count: 1 }, { from: '15:00', to: '20:00', count: 1 }], people, weights: { r972500000001: 3, r972500000002: 1 }, avail: {}, isHoliday: () => false });
  assert.equal(r.hours.r972500000001 + r.hours.r972500000002, 40); assert.ok(r.hours.r972500000001 >= 2.5 * r.hours.r972500000002, JSON.stringify(r.hours));
  const ex = [{ kind: 'rep', pid: 'r972500000002', date: '2026-12-06', from: '10:00', to: '15:00' }];
  const r2 = _bp({ dates: ['2026-12-06'], slots: [{ from: '10:00', to: '15:00', count: 1 }], people, avail: {}, existing: ex, isHoliday: () => false });
  assert.equal(r2.shifts.length, 0, 'the slot is already covered');
});
test('auto plan: slots and weights are cleaned', () => {
  assert.deepEqual(_ns([{ from: '9:00', to: '13:00', count: 9 }, { from: '15:00', to: '14:00' }, null]), [{ from: '09:00', to: '13:00', count: 6 }]);
  assert.deepEqual(_nw({ a: 3, b: 7 }, ['a', 'b', 'c']), { a: 3, b: 2, c: 2 });
});

/* ── 05/12 the calendar feed ── */
import { icsOf as _ics, calToken as _ct, crewCalRoute as _ccr } from '../crew.js';
test('calendar feed: hours in UTC, an event without hours is a whole day, team feed carries the first name, never a phone', () => {
  const t = _ics({ title: 'x', names: { r972500000001: 'דנה כהן', h972500000002: 'שיר לוי' }, now: Date.UTC(2026, 11, 5), shifts: [
    { kind: 'rep', id: 'abcdefabcdef', pid: 'r972500000001', date: '2026-12-07', from: '10:00', to: '15:00' },
    { kind: 'hostess', id: 'dddddddd:972500000002', pid: 'h972500000002', date: '2026-12-10', from: '', to: '', name: 'חתונת פרץ; 0541234567', city: 'נתניה' }] });
  assert.ok(t.includes('DTSTART:20261207T080000Z') && t.includes('DTEND:20261207T130000Z'), 'Israel winter time is UTC+2');
  assert.ok(t.includes('DTSTART;VALUE=DATE:20261210') && t.includes('DTEND;VALUE=DATE:20261211'));
  assert.ok(t.includes('SUMMARY:דנה · משמרת מוקד') && t.includes('SUMMARY:שיר · חתונת פרץ') && t.includes('LOCATION:נתניה'));
  assert.ok(!/9725\d{8}|0541234567|כהן|לוי/.test(t)); assert.ok(t.startsWith('BEGIN:VCALENDAR\r\n') && t.endsWith('END:VCALENDAR\r\n'));
  const own = _ics({ shifts: [{ kind: 'rep', id: 'abcdefabcdef', pid: 'r972500000001', date: '2026-12-07', from: '10:00', to: '15:00' }] }); assert.ok(own.includes('SUMMARY:משמרת מוקד'));
});
test('calendar feed route: only a known address answers; a rep sees only her own shifts; reset kills the old address', async () => {
  const m = new Map(), RATE = { get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); }, list: async ({ prefix }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) };
  const env = { RATE }, now = Date.UTC(2026, 11, 6, 10);
  m.set('crewshift:2026-12', JSON.stringify([{ id: 'aaaaaaaaaaaa', pid: 'r972500000001', date: '2026-12-07', from: '10:00', to: '15:00' }, { id: 'bbbbbbbbbbbb', pid: 'r972500000002', date: '2026-12-08', from: '10:00', to: '15:00' }]));
  const get = async tok => { const r = await _ccr(new Request('https://x/api/crew-cal/' + tok + '.ics'), env, { now }); return { status: r.status, text: await r.text(), type: r.headers.get('Content-Type') }; };
  assert.equal((await get('0'.repeat(32))).status, 404);
  const tok = await _ct(env, 'r972500000001'); assert.equal(await _ct(env, 'r972500000001'), tok, 'one address per worker');
  const a = await get(tok); assert.equal(a.status, 200); assert.ok(/text\/calendar/.test(a.type)); assert.ok(a.text.includes('20261207T080000Z') && !a.text.includes('20261208'), 'only her own');
  const tok2 = await _ct(env, 'r972500000001', true); assert.notEqual(tok2, tok); assert.equal((await get(tok)).status, 404); assert.equal((await get(tok2)).status, 200);
});

/* ── 05/12 the automatic plan for hostesses (by event) ── */
import { buildHostPlan as _bhp } from '../crew.js';
test('hostess plan: fills what is missing, never a day off, never two events on one day, never the one already there', () => {
  const people = [{ pid: 'h972500000021', name: 'הילה' }, { pid: 'h972500000022', name: 'שיר' }];
  const events = [{ tok8: 'aaaaaaaa', date: '2027-01-21', name: 'חתונה א', need: 2, assigned: ['972500000021'] }, { tok8: 'bbbbbbbb', date: '2027-01-21', name: 'חתונה ב', need: 1, assigned: [] }, { tok8: 'cccccccc', date: '2027-01-28', name: 'חתונה ג', need: 1, assigned: [] }];
  const existing = [{ kind: 'hostess', id: 'aaaaaaaa:972500000021', pid: 'h972500000021', date: '2027-01-21' }];
  const avail = { h972500000022: { weekly: {}, ex: { '2027-01-28': 'off' } } };
  const r = _bhp({ events, people, avail, existing });
  assert.deepEqual(r.assign.map(a => a.tok8 + ' ' + a.pid), ['aaaaaaaa h972500000022', 'cccccccc h972500000021']);
  assert.deepEqual(r.gaps, [{ tok8: 'bbbbbbbb', date: '2027-01-21', name: 'חתונה ב', missing: 1 }], 'both are busy that day: reported, not forced');
  assert.deepEqual(r.load, { h972500000021: 2, h972500000022: 1 });
});
test('hostess plan: priority 3 gets about three times the events of priority 1; an event that is full gets nobody', () => {
  const people = [{ pid: 'h972500000021', name: 'הילה' }, { pid: 'h972500000022', name: 'שיר' }];
  const events = Array.from({ length: 8 }, (_, i) => ({ tok8: String(i).repeat(8), date: '2027-02-' + String(i + 1).padStart(2, '0'), name: 'אירוע ' + i, need: 1, assigned: [] }));
  const r = _bhp({ events, people, weights: { h972500000021: 3, h972500000022: 1 }, avail: {} });
  assert.deepEqual([r.load.h972500000021, r.load.h972500000022], [6, 2]); assert.equal(r.gaps.length, 0);
  const full = _bhp({ events: [{ tok8: 'aaaaaaaa', date: '2027-02-01', need: 1, assigned: ['972500000022'] }], people, avail: {} });
  assert.deepEqual([full.assign.length, full.gaps.length], [0, 0]);
});
test('hostess plan route: a proposal saves nothing; saving goes through the hand-assignment door and skips a clash', async () => {
  const st = world({ 'hostassign:aaaaaaaa': J([HILA]) });
  const ev = [{ tok8: 'aaaaaaaa', date: '2027-01-21', name: 'חתונת כהן', city: 'אשדוד', need: 2, assigned: [] }, { tok8: 'bbbbbbbb', date: '2027-01-10', name: 'עבר', need: 1 }, { tok8: 'XYZ', date: '2027-01-22', need: 1 }, { tok8: 'cccccccc', date: '2027-01-22', name: 'בלי צורך', need: 0 }];
  let r = await call(st, MANAGER, { action: 'host-plan', from: '2027-01-17', to: '2027-01-23', events: ev });
  assert.deepEqual(r.j.assign.map(a => [a.tok8, a.pid, a.name, a.city]), [['aaaaaaaa', 'h' + SHIR, 'חתונת כהן', 'אשדוד']], 'the stored assignment (Hila) is used, not the list the page sent; past, malformed and need-0 events are dropped');
  assert.deepEqual(JSON.parse(st.m.get('hostassign:aaaaaaaa')), [HILA], 'a proposal writes no assignment'); assert.equal(st.m.get('hostshift:aaaaaaaa:' + SHIR), undefined);
  r = await call(st, MANAGER, { action: 'host-plan', from: '2027-01-17', to: '2027-01-23', cfg: true, weights: { ['h' + SHIR]: 3, junk: 9 } });
  assert.deepEqual(r.j.weights, { ['h' + HILA]: 2, ['h' + SHIR]: 3 }); assert.deepEqual(JSON.parse(st.m.get('crewplan')).host_weights, { ['h' + HILA]: 2, ['h' + SHIR]: 3 });
  await call(st, SID_S, { action: 'avail-set', patch: { date: '2027-01-21', value: 'off' } });   /* Shir marks the day off between the proposal and the save */
  r = await call(st, MANAGER, { action: 'host-plan-save', assign: [{ pid: 'h' + SHIR, tok8: 'aaaaaaaa', date: '2027-01-21', name: 'חתונת כהן', city: 'אשדוד' }, { pid: 'h' + SHIR, tok8: 'dddddddd', date: '2027-01-25', name: 'בר מצווה' }, { pid: 'h' + SHIR, tok8: 'eeeeeeee', date: '2027-01-05' }, { pid: 'r' + DANA, tok8: 'ffffffff', date: '2027-01-26' }] });
  assert.deepEqual([r.j.saved, r.j.skipped], [1, 3], 'the day off, the past date and the rep are skipped');
  assert.deepEqual(JSON.parse(st.m.get('hostassign:aaaaaaaa')), [HILA]); assert.deepEqual(JSON.parse(st.m.get('hostassign:dddddddd')), [SHIR]); assert.equal(JSON.parse(st.m.get('hostshift:dddddddd:' + SHIR)).date, '2027-01-25');
  assert.equal((await call(st, 'dana@x.co', { action: 'host-plan', events: ev })).status, 403); assert.equal((await call(st, SID_H, { action: 'host-plan-save', assign: [] })).status, 403);
});

/* ── 29/12 the team area: the week board, attendance, payroll ── */
import { attendance, lowTalk, balanceOf, PAY_METHODS, openShifts, normShifts } from '../crew.js';
test('board: the calendar read carries the three shifts and who ANSWERED the weekly link; an assignment through it refuses an event that bought no hostess', async () => {
  const st = world({ ['repweek:' + DANA]: J({ week: '2027-01-10', at: 'x', can: { '2027-01-14': ['m', 'zz'], '2027-02-20': ['e'] } }), ['hostweek:' + HILA]: J({ week: '2027-01-10', at: 'x', can: ['2027-01-14'], off: ['2027-01-15'] }),
    'crewcfg': J({ shifts: { m: { from: '08:00', to: '12:00' } } }), 'hostessbook:dddddddd-1': J({ date: '2027-01-14', n: 1 }) });
  let r = await call(st, MANAGER, { action: 'read', view: 'calendar', from: '2027-01-10', to: '2027-01-16' });
  assert.deepEqual(r.j.slots.map(x => [x.id, x.he, x.from, x.to]), [['m', 'בוקר', '08:00', '12:00'], ['n', 'צהריים', '13:00', '17:00'], ['e', 'ערב', '17:00', '21:00']]);
  assert.deepEqual(r.j.said, { ['r' + DANA]: { '2027-01-14': ['m'] }, ['h' + HILA]: { '2027-01-14': ['day'], '2027-01-15': [] } });
  assert.equal((await call(st, 'dana@x.co', { action: 'read', view: 'calendar' })).status, 403);
  r = await call(st, MANAGER, { action: 'host-assign', pid: 'h' + HILA, tok8: 'eeeeeeee', date: '2027-01-15', name: 'אירוע בדיקה', on: true, bought_only: true });
  assert.deepEqual([r.j.ok, r.j.error], [false, 'not-bought']); assert.equal(st.m.get('hostassign:eeeeeeee'), undefined);
  r = await call(st, MANAGER, { action: 'host-assign', pid: 'h' + HILA, tok8: 'dddddddd', date: '2027-01-14', name: 'חתונת בדיקה', on: true, bought_only: true });
  assert.equal(r.j.ok, true); assert.deepEqual(JSON.parse(st.m.get('hostassign:dddddddd')), [HILA]); assert.ok(st.m.get('hostshift:dddddddd:' + HILA), 'the pay clock shift is written by the same writer as always');
  /* the owner changes one setting: the shift hours he set stay */
  r = await call(st, OWNER, { action: 'cfg-set', cfg: { manager_sees_pay: true } }); assert.deepEqual(r.j.cfg.shifts.m, { from: '08:00', to: '12:00' });
  assert.deepEqual(openShifts('2027-01-15', normShifts(null)), ['m'], 'Friday'); assert.deepEqual(openShifts('2027-01-16', normShifts(null)), []);
});
test('attendance: an agent\'s day in plain numbers, the "mostly without calls" mark, worded actions only; a hostess\'s reports; nobody but the leads', async () => {
  assert.deepEqual([lowTalk(3601, 900), lowTalk(3600, 0), lowTalk(7200, 1800), lowTalk(7200, 1799)], [true, false, false, true]);
  const st = world({ ['cctalk:' + DANA + ':2027-01-12']: J({ s: 6900, n: 23 }), ['cctalk:' + MAYA + ':2027-01-12']: J({ s: 600, n: 4 }) });
  const put = (day, hm, phone, out) => { const tin = ilEpoch(day, hm); return st.put(`callshiftlog:2027-01:${phone}:${tin}`, '1', { metadata: { in: tin, out: tin + out * 60000, by: 'x' } }); };
  await put('2027-01-12', '10:00', DANA, 220); await put('2027-01-12', '09:00', MAYA, 180);
  const act = (day, hm, u, a, m) => { const ts = ilEpoch(day, hm); return st.put(`act:${day}:${ts}:${Math.random().toString(16).slice(2, 10)}`, '1', { metadata: { u, a, p: '/api/x', ...(m ? { m: 1, t: 'abcd1234' } : {}) } }); };
  await act('2027-01-12', '10:05', 'dana@x.co', 'סימנה ליד כ"לא רלוונטי"', true); await act('2027-01-12', '10:20', 'dana@x.co', '/api/leads', false); await act('2027-01-12', '11:00', 'dana@x.co', 'עדכנה תשובה של אורח: מגיעים 2', true);
  await act('2027-01-12', '10:30', 'maya@x.co', 'משהו של מאיה', true);
  await st.put(`stafflog:2027-01-10:${ilEpoch('2027-01-10', '17:52')}:${HILA}`, '1', { metadata: { n: 'הילה', k: 'arrive', t: '17:52', at: '17:52', x: 'דיווח עם צילום חי', tok: 'aaaaaaaa-rest', ev: 'חתונת בדיקה', img: 1, lat: 32.08, lon: 34.78, acc: 12 } });
  await st.put(`stafflog:2027-01-10:${ilEpoch('2027-01-10', '23:40')}:${HILA}`, '1', { metadata: { n: 'הילה', k: 'leave', t: '23:30', at: '23:40', x: 'יצאתי ב 23:30', tok: 'aaaaaaaa-rest', ev: 'חתונת בדיקה' } });
  await call(st, OWNER, { action: 'host-assign', pid: 'h' + HILA, tok8: 'aaaaaaaa', date: '2027-01-10', name: 'חתונת בדיקה', city: 'אשדוד', on: true });
  await call(st, OWNER, { action: 'host-assign', pid: 'h' + SHIR, tok8: 'aaaaaaaa', date: '2027-01-10', name: 'חתונת בדיקה', city: 'אשדוד', on: true });
  const r = await call(st, MANAGER, { action: 'read', view: 'attend', from: '2027-01-12' });
  assert.deepEqual([r.j.from, r.j.to, r.j.dates.length], ['2027-01-10', '2027-01-16', 7]);
  const dana = r.j.reps.find(x => x.pid === 'r' + DANA), d = dana.days['2027-01-12'];
  assert.deepEqual([d.avail, d.talk, d.calls, d.acts, d.low, d.shifts], [13200, 6900, 23, 3, false, [{ from: '10:00', to: '13:40' }]]);
  assert.deepEqual(d.log, [{ t: '10:05', a: 'סימנה ליד כ"לא רלוונטי"' }, { t: '11:00', a: 'עדכנה תשובה של אורח: מגיעים 2' }], 'only the worded rows, never a route name');
  assert.ok(!J(d).includes('/api/') && !J(d).includes('מאיה'));
  const maya = r.j.reps.find(x => x.pid === 'r' + MAYA).days['2027-01-12']; assert.deepEqual([maya.avail, maya.talk, maya.low, maya.acts], [10800, 600, true, 1]);
  assert.deepEqual(Object.keys(dana.days), ['2027-01-12'], 'a day with nothing is not listed'); assert.deepEqual(dana.tot, { avail: 13200, talk: 6900, calls: 23, acts: 3 });
  const hila = r.j.hosts.find(x => x.pid === 'h' + HILA).events[0];
  assert.deepEqual([hila.date, hila.event, hila.arrive, hila.leave, hila.located], ['2027-01-10', 'חתונת בדיקה', '17:52', '23:30', true]);
  assert.match(hila.photo, /^\/api\/staff-photo\?d=2027-01-10&ts=\d+&p=972500000021&sig=[0-9a-f]{32}$/); assert.equal(hila.tech.length, 2); assert.deepEqual([hila.tech[0].lat, hila.tech[0].acc], [32.08, 12]);
  const shir = r.j.hosts.find(x => x.pid === 'h' + SHIR).events[0]; assert.deepEqual([shir.arrive, shir.leave, shir.located, shir.photo, shir.tech], ['', '', false, '', []], 'assigned, reported nothing');
  assert.ok(!/\bip\b/i.test(r.text), 'no device address anywhere');
  for (const who of ['dana@x.co', SID_H]) assert.equal((await call(st, who, { action: 'read', view: 'attend' })).status, 403);
});
test('payroll: an agent\'s month is marked paid with date, method and reference; owed / paid / open; the owners are not in it; amounts only for who sees pay', async () => {
  assert.deepEqual(balanceOf(475, 300), { owed: 475, paid: 300, open: 175 }); assert.deepEqual(balanceOf(100, 150).open, 0); assert.deepEqual(PAY_METHODS, ['transfer', 'bit', 'cash', 'invoice']);
  const st = world({ ['crewpay:' + DANA]: J({ mode: 'hour', rate: 50 }), ['crewpay:' + MAYA]: J({ mode: 'hour', rate: 60 }), 'cfg:unpaid_staff': J([MAYA]) });
  const put = (day, hm, phone, mins) => { const tin = ilEpoch(day, hm); return st.put(`callshiftlog:2027-01:${phone}:${tin}`, '1', { metadata: { in: tin, out: tin + mins * 60000, by: 'x' } }); };
  await put('2027-01-11', '10:00', DANA, 330); await put('2027-01-11', '10:00', MAYA, 120);
  let r = await call(st, OWNER, { action: 'read', view: 'hours' }), dana = r.j.people.find(x => x.pid === 'r' + DANA), maya = r.j.people.find(x => x.pid === 'r' + MAYA);
  assert.deepEqual(dana.balance, { owed: 275, paid: 0, open: 275 }); assert.equal(dana.paid, undefined); assert.deepEqual(dana.roles, ['rep']);
  assert.deepEqual([maya.unpaid, maya.pay, maya.balance, maya.hours], [true, undefined, undefined, 2], 'an owner: hours yes, payroll no');
  assert.deepEqual(r.j.methods.map(m => m.he), ['העברה', 'ביט', 'מזומן', 'כנגד חשבונית']);
  /* the manager: no amounts, and no marking, while the owner's switch is off */
  r = await call(st, MANAGER, { action: 'read', view: 'hours' }); assert.ok(!/balance|"paid"|"pay"|methods|unpaid/.test(r.text));
  assert.equal((await call(st, MANAGER, { action: 'pay-mark', pid: 'r' + DANA, month: '2027-01' })).status, 403);
  for (const bad of [{ pid: 'x' + DANA }, { pid: 'r' + DANA, month: '2027-02' }, { pid: 'r' + DANA, month: 'x' }]) assert.equal((await call(st, OWNER, { action: 'pay-mark', month: '2027-01', ...bad })).j.error, 'bad-input');
  assert.equal((await call(st, OWNER, { action: 'pay-mark', pid: 'r' + MAYA, month: '2027-01' })).j.error, 'not-in-payroll');
  r = await call(st, OWNER, { action: 'pay-mark', pid: 'r' + DANA, month: '2027-01', date: '2027-01-12', method: 'bit', ref: '  אסמכתה 4471  ', amount: 9999 });
  assert.deepEqual([r.j.ok, r.j.changed, r.j.person.balance, r.j.person.paid.method_he, r.j.person.paid.ref, r.j.person.paid.date], [true, true, { owed: 275, paid: 275, open: 0 }, 'ביט', 'אסמכתה 4471', '2027-01-12']);
  const rec = JSON.parse(st.m.get('crewpaid:r' + DANA + ':2027-01')); assert.deepEqual([rec.amount, rec.by], [275, OWNER], 'the amount is the server\'s, never the request\'s');
  /* she works two more hours after the payment: they show as open */
  await put('2027-01-12', '10:00', DANA, 120);
  r = await call(st, OWNER, { action: 'read', view: 'hours' }); assert.deepEqual(r.j.people.find(x => x.pid === 'r' + DANA).balance, { owed: 375, paid: 275, open: 100 });
  r = await call(st, OWNER, { action: 'pay-mark', pid: 'r' + DANA, month: '2027-01', on: false }); assert.deepEqual([r.j.person.paid, r.j.person.balance.open], [undefined, 375]); assert.equal(st.m.get('crewpaid:r' + DANA + ':2027-01'), undefined);
  /* the switch on: the manager sees and marks */
  await call(st, OWNER, { action: 'cfg-set', cfg: { manager_sees_pay: true } });
  r = await call(st, MANAGER, { action: 'pay-mark', pid: 'r' + DANA, month: '2027-01', method: 'nope' }); assert.deepEqual([r.j.ok, r.j.person.paid.method_he, r.j.person.paid.date], [true, 'העברה', '2027-01-13']);
  for (const who of ['dana@x.co', SID_H]) assert.equal((await call(st, who, { action: 'pay-mark', pid: 'r' + DANA, month: '2027-01' })).status, 403);
  r = await call(st, 'dana@x.co', { action: 'read', view: 'hours' }); assert.ok(!/balance|methods/.test(r.text), 'her own screen is as it was');
});

test('29/12 payroll: a hostess month is marked paid like an agent\'s; shifts marked one by one are not counted twice; an owner hostess stays out', async () => {
  const sh = (tok, phone, date, extra = {}) => ({ ['hostshift:' + tok + ':' + phone]: J({ date, name: 'אירוע בדיקה', city: 'חולון', mode: 'event', rate: 300, ...extra }) });
  const st = world({ ...sh('aaaaaaaa', HILA, '2027-01-05'), ...sh('bbbbbbbb', HILA, '2027-01-08', { paid: { at: '2027-01-09T10:00:00Z', by: 'x' } }), ...sh('cccccccc', SHIR, '2027-01-06'),
    hostshiftidx: J(['aaaaaaaa:' + HILA, 'bbbbbbbb:' + HILA, 'cccccccc:' + SHIR]), 'cfg:unpaid_staff': J([SHIR]), ['hostpay:' + HILA]: J({ mode: 'event', rate: 300 }), ['hostpay:' + SHIR]: J({ mode: 'event', rate: 300 }) });
  let r = await call(st, OWNER, { action: 'read', view: 'hours' }), hila = r.j.people.find(x => x.pid === 'h' + HILA), shir = r.j.people.find(x => x.pid === 'h' + SHIR);
  assert.deepEqual(hila.balance, { owed: 600, paid: 300, open: 300 }, 'one shift was marked paid in the hostess-pay screen'); assert.equal(hila.paid, undefined);
  assert.deepEqual([shir.unpaid, shir.pay, shir.balance], [true, undefined, undefined]);
  assert.equal((await call(st, OWNER, { action: 'pay-mark', pid: 'h' + SHIR, month: '2027-01' })).j.error, 'not-in-payroll');
  r = await call(st, OWNER, { action: 'pay-mark', pid: 'h' + HILA, month: '2027-01', date: '2027-01-12', method: 'cash', ref: 'קבלה 12' });
  assert.deepEqual([r.j.ok, r.j.person.balance, r.j.person.paid.method_he, r.j.person.paid.ref, r.j.person.paid.date], [true, { owed: 600, paid: 600, open: 0 }, 'מזומן', 'קבלה 12', '2027-01-12']);
  assert.equal(JSON.parse(st.m.get('crewpaid:h' + HILA + ':2027-01')).amount, 600);
  assert.equal(JSON.parse(st.m.get('hostshift:aaaaaaaa:' + HILA)).paid, undefined, 'the month mark writes no per-shift mark');
  r = await call(st, OWNER, { action: 'read', view: 'hours' }); hila = r.j.people.find(x => x.pid === 'h' + HILA);
  assert.deepEqual([hila.balance, hila.paid.amount], [{ owed: 600, paid: 600, open: 0 }, 600]);
  r = await call(st, OWNER, { action: 'pay-mark', pid: 'h' + HILA, month: '2027-01', on: false });
  assert.deepEqual([r.j.person.paid, r.j.person.balance], [undefined, { owed: 600, paid: 300, open: 300 }], 'the mark off: the per-shift mark still counts');
  assert.equal((await call(st, MANAGER, { action: 'pay-mark', pid: 'h' + HILA, month: '2027-01' })).status, 403);
});
