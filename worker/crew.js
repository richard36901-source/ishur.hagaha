/* ============================================================================
   ishur.io · crew.js · the staff module (04/12/2026, Richard: "manage all staff
   from our own system")
   ----------------------------------------------------------------------------
   Four roles: owner (ריצארד), manager (שלו), rep (מוקדנית), hostess (דיילת).
   One page (crew.html) and one route (POST /api/crew {action, ...}).

   WHO IS ASKING — the channel decides the role, never a field the client sends:
     · body.s = a hostess's personal link id (staffsid:<sid>, staff.js)  → hostess,
       always, even when that phone belongs to an owner or a manager
     · a Google session (auth.js authGate swaps it for the admin key and sets
       x-ishur-user)  → owner (user.role 'owner') · manager (roles.js 'admin') ·
       rep (a caller:<phone> record with that email) · anyone else: refused
     · the admin key with no signed-in user (a script, an admin phone session)
       → owner. isAdmin() alone is NOT a role check: it is true for every
       signed-in person.
   Every action goes through ACTIONS → can(role, action); an unknown action is refused.
   "Her own" data takes the person from the identity above; a pid in the body is ignored.

   REUSED, not forked (team.html and calendar.html keep reading the same keys):
     hostess  staff: hostunavail: hostassign: hostshift: hostshiftidx hostpay: stafflog:
     rep      caller: callshift: callshiftlog:
   NEW keys:
     crewavail:<pid>       {weekly:{0..6: 'off'|[{from,to}]}, ex:{date: 'on'|'off'|[{from,to}]}}
     crewshift:<YYYY-MM>   [{id, pid, date, from, to, note, by, at}]   planned rep shifts
     crewpay:<phone>       {mode:'hour'|'event', rate}                 a rep's pay rule
     crewcfg               {manager_sees_pay:false, event_hours:6, shifts:{m,n,e: {from,to}}}
     repweek:<phone>       {week, at, can:{date:[m|n|e]}}              an agent's answer to the weekly link (29/12)
     crewaudit:<YYYY-MM>   [{at, by, pid, date, was, now, reason}]     hand corrections
   pid = 'h'+phone (hostess) · 'r'+phone (rep).
   Month rule (as the existing screens): a rep shift belongs to the month it starts
   in (Israel time); a hostess shift to its event date.
   §1 permissions · §2 Israel time · §3 availability · §4 conflicts · §5 hours and
   earnings (all pure, test/crew.test.mjs) · §6 I/O
   ========================================================================== */
import { OWNER_PHONE } from './evlog.js';
import { okJson, deny, isAdmin, kvPrefix } from './lib.js';
import { normEmail, getUser, SEED_USERS } from './auth.js';
import { rolesOf } from './roles.js';
import { closeShift, hoursOf, MAX_SHIFT_MS, ilMonth, clock, logShift } from './callers.js';
import { normPay, normHm, hoursBetween, payData, syncShift } from './hostess-pay.js';
import { isNoContactDay } from './shir.js';
import { staffPhotoPath } from './staff.js';

/* ── §1 permissions ───────────────────────────────────────────────────────── */
export const ROLES = ['owner', 'manager', 'rep', 'hostess'];
export const ROLE_HE = { owner: 'בעלים', manager: 'מנהלת', rep: 'מוקדנית', hostess: 'דיילת' };
/* action → who. 'cfg' = the manager only when the owner's setting allows it.
   A fifth role (the code already has designs and finance pages: a designer, an accountant) is one more column here
   and one more line in SCREENS; nothing else reads role names. */
const P = {
  'week.own':        { owner: 1, manager: 1, rep: 1, hostess: 1 },
  'avail.own':       { rep: 1, hostess: 1 },
  'hours.own':       { rep: 1, hostess: 1 },
  'pay.own':         { rep: 1, hostess: 1 },
  'clock.self':      { rep: 1 },
  'checkin.event':   { hostess: 1 },
  'queue.calls':     { owner: 1, manager: 1, rep: 1 },
  'events.assigned': { owner: 1, manager: 1, hostess: 1 },
  'team.view':       { owner: 1, manager: 1 },
  'shift.assign':    { owner: 1, manager: 1 },
  'avail.any':       { owner: 1, manager: 1 },
  'hours.all':       { owner: 1, manager: 1 },
  'hours.fix':       { owner: 1, manager: 1 },
  'attend.view':     { owner: 1, manager: 1 },   /* 29/12 the attendance tab */
  'pay.all':         { owner: 1, manager: 'cfg' },
  'pay.rates':       { owner: 1 },
  'settings.owner':  { owner: 1 },
};
export const ACTION_IDS = Object.keys(P);
export function can(role, action, opts = {}) {
  const row = Object.prototype.hasOwnProperty.call(P, action) ? P[action] : null;
  if (!row || !ROLES.includes(role)) return false;
  const v = row[role];
  if (v === 'cfg') return !!(opts && opts.managerSeesPay === true);
  return v === 1;
}
/* the tabs each role gets, in order (29/12: the leads got the attendance tab, so the owner has six) */
export const SCREENS = {
  owner:   ['week', 'calendar', 'attend', 'team', 'hours', 'settings'],
  manager: ['week', 'calendar', 'attend', 'team', 'hours'],
  rep:     ['week', 'avail', 'hours'],
  hostess: ['week', 'avail', 'hours'],
};
export const permsOf = (role, opts) => ACTION_IDS.filter(a => can(role, a, opts));

/* ── §2 Israel time ───────────────────────────────────────────────────────── */
const TZ = 'Asia/Jerusalem';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/, MONTH_RE = /^\d{4}-\d{2}$/;
const partsOf = ts => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ts)).map(x => [x.type, x.value]));
export const ilDay = (ts = Date.now()) => { const p = partsOf(ts); return `${p.year}-${p.month}-${p.day}`; };
export const ilHm = (ts = Date.now()) => { const p = partsOf(ts); return `${p.hour}:${p.minute}`; };
const offsetAt = ts => { const p = partsOf(ts); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ts / 1000) * 1000; };
/* an Israel wall-clock date + time → the moment (summer and winter time both) */
export function ilEpoch(date, hm = '00:00') {
  const [y, m, d] = String(date).split('-').map(Number), [h, mi] = String(hm).split(':').map(Number);
  const wall = Date.UTC(y, m - 1, d, h || 0, mi || 0);
  return wall - offsetAt(wall - offsetAt(wall));
}
export const validDate = v => { if (!DATE_RE.test(String(v || ''))) return false; const [y, m, d] = v.split('-').map(Number), t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d; };
export const addDays = (date, n) => { const [y, m, d] = date.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };   /* a calendar date, not a moment: UTC maths is exact here */
export const dowOf = date => { const [y, m, d] = date.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };   /* 0 = Sunday … 6 = Saturday */
export const weekStart = date => addDays(date, -dowOf(date));
export const monthEnd = month => { const [y, m] = month.split('-').map(Number); return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };
export const minOf = hm => { const v = normHm(hm); return v ? Number(v.slice(0, 2)) * 60 + Number(v.slice(3)) : -1; };

/* ── §3 availability ──────────────────────────────────────────────────────── */
const MAX_EX = 200;
/* [{from,to}] → valid, sorted, merged; null when nothing valid is left. A range ends after it starts (no overnight ranges). */
export function normRanges(v) {
  const rs = (Array.isArray(v) ? v : []).map(r => ({ a: minOf(r && r.from), b: minOf(r && r.to) })).filter(r => r.a >= 0 && r.b > r.a).sort((x, y) => x.a - y.a);
  const out = [];
  for (const r of rs) { const last = out[out.length - 1]; if (last && r.a <= last.b) last.b = Math.max(last.b, r.b); else out.push({ ...r }); }
  const hm = n => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
  return out.length ? out.slice(0, 4).map(r => ({ from: hm(r.a), to: hm(r.b) })) : null;
}
const normSlot = (v, allowOn) => (v === 'off' ? 'off' : allowOn && v === 'on' ? 'on' : normRanges(v));
export function normAvail(raw, today = '') {
  const out = { weekly: {}, ex: {} }, r = raw && typeof raw === 'object' ? raw : {};
  for (let d = 0; d < 7; d++) { const s = normSlot((r.weekly || {})[d], false); if (s) out.weekly[d] = s; }
  const from = today ? addDays(today, -7) : '';
  for (const date of Object.keys(r.ex || {}).filter(validDate).filter(x => !from || x >= from).sort().slice(0, MAX_EX)) { const s = normSlot(r.ex[date], true); if (s) out.ex[date] = s; }
  return out;
}
/* what one day looks like: free all day, off, or only inside these ranges. An exception beats the weekly pattern. */
export function availOn(avail, date) {
  const a = avail || {}, ex = (a.ex || {})[date];
  if (ex === 'off') return { state: 'off', ranges: [], source: 'exception' };
  if (ex === 'on') return { state: 'free', ranges: [], source: 'exception' };
  if (Array.isArray(ex)) return { state: 'ranges', ranges: ex, source: 'exception' };
  const w = (a.weekly || {})[dowOf(date)];
  if (w === 'off') return { state: 'off', ranges: [], source: 'weekly' };
  if (Array.isArray(w)) return { state: 'ranges', ranges: w, source: 'weekly' };
  return { state: 'free', ranges: [], source: 'default' };
}
/* is she available for the whole of from–to on that date? No times given = the whole day counts. */
export function covers(avail, date, from = '', to = '') {
  const d = availOn(avail, date);
  if (d.state === 'free') return true;
  if (d.state === 'off') return false;
  const a = minOf(from), b = minOf(to);
  if (a < 0 || b < 0) return true;   /* an event with no hours yet: she works part of that day, so it is not a clash */
  return d.ranges.some(r => minOf(r.from) <= a && minOf(r.to) >= (b > a ? b : 1440));
}
/* one change to the record. patch = {dow, value} (the weekly pattern) or {date, value} (one date; value null = back to the pattern).
   Only today and later can be changed. → {ok, avail} | {ok:false, error} */
export function planAvail(cur, patch, today) {
  const a = normAvail(cur, today), p = patch || {};
  if (p.dow !== undefined && p.dow !== null) {
    const d = Number(p.dow); if (!Number.isInteger(d) || d < 0 || d > 6) return { ok: false, error: 'bad-day' };
    if (p.value === null || p.value === 'free') delete a.weekly[d];
    else { const s = normSlot(p.value, false); if (!s) return { ok: false, error: 'bad-range' }; a.weekly[d] = s; }
    return { ok: true, avail: a };
  }
  if (!validDate(p.date)) return { ok: false, error: 'bad-date' };
  if (p.date < today) return { ok: false, error: 'past-date' };
  if (p.value === null) delete a.ex[p.date];
  else { const s = normSlot(p.value, true); if (!s) return { ok: false, error: 'bad-range' }; if (!a.ex[p.date] && Object.keys(a.ex).length >= MAX_EX) return { ok: false, error: 'too-many' }; a.ex[p.date] = s; }
  return { ok: true, avail: a };
}

/* ── §4 shifts and conflicts ──────────────────────────────────────────────── */
export const FRIDAY_END = 13 * 60;   /* the same Friday close as the call window (shir.js) */
/* a rep works the phones, so her shifts follow the contact rules: nothing on Saturday (Shabbat and Motzei Shabbat),
   Friday only until 13:00, nothing on a holiday or its eve. Hostess shifts are events and are not limited here. */
export function shabbatClash(date, to = '') {
  const d = dowOf(date);
  if (d === 6) return true;
  return d === 5 && minOf(to) > FRIDAY_END;
}
export const overlaps = (a, b) => a.date === b.date && minOf(a.from) < minOf(b.to) && minOf(b.from) < minOf(a.to);
/* a planned rep shift is valid when the date is real and it ends after it starts, the same day */
export function shiftError(s) {
  if (!s || !validDate(s.date)) return 'bad-date';
  const a = minOf(s.from), b = minOf(s.to);
  if (a < 0 || b < 0 || b <= a) return 'bad-hours';
  if (b - a > MAX_SHIFT_MS / 60000) return 'too-long';
  return '';
}
export const HARD = ['overlap', 'shabbat', 'holiday'];   /* never saved · the rest ('unavailable', 'same-day') need the manager's "anyway" */
export const CONFLICT_HE = { overlap: 'כבר משובצת בשעות האלה', shabbat: 'שבת או שישי אחרי 13:00', holiday: 'חג או ערב חג', unavailable: 'סימנה שהיא לא זמינה', 'same-day': 'משובצת לאירוע נוסף באותו יום' };
/* shift = {kind:'rep'|'hostess', id, pid, date, from, to}; others = the same person's other shifts; isHoliday(date) */
export function conflictsOf(shift, { avail = null, others = [], isHoliday = isNoContactDay } = {}) {
  const out = [], mine = others.filter(o => o.pid === shift.pid && o.id !== shift.id);
  if (shift.kind === 'rep') {
    if (mine.some(o => o.kind === 'rep' && overlaps(shift, o))) out.push('overlap');
    if (shabbatClash(shift.date, shift.to)) out.push('shabbat');
    if (isHoliday(shift.date)) out.push('holiday');
    if (!covers(avail, shift.date, shift.from, shift.to)) out.push('unavailable');
  } else {
    if (mine.some(o => o.kind === 'hostess' && o.date === shift.date)) out.push('same-day');
    if (!covers(avail, shift.date, shift.from, shift.to)) out.push('unavailable');
  }
  return out;
}
export const blocking = list => list.filter(c => HARD.includes(c));

/* ── §5 hours and earnings ────────────────────────────────────────────────── */
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
export const plannedHours = s => { const a = minOf(s.from), b = minOf(s.to); return a < 0 || b <= a ? 0 : r2((b - a) / 60); };
/* ── the automatic week plan (05/12/2026, Richard: "זה יבנה לוז ... ויהיה תעדוף") ─────────────────────────────
   slots = the cover wanted on every working day: [{from, to, count}]. weights = {pid: 1|2|3} (3 = gets more shifts).
   For each day and slot it takes the people who are free for the whole slot (their availability, no shift that overlaps,
   not Shabbat, not a holiday) and gives the slot to whoever has the fewest hours for her weight so far this week.
   Nothing is saved here: the answer is a proposal the manager looks at first. → {shifts, gaps, hours} */
export function normSlots(v) {
  const out = [];
  for (const x of Array.isArray(v) ? v.slice(0, 6) : []) { const from = normHm(x && x.from), to = normHm(x && x.to), count = Math.max(1, Math.min(6, Math.round(Number(x && x.count) || 1)));
    if (from && to && minOf(to) > minOf(from)) out.push({ from, to, count }); }
  return out;
}
export const normWeights = (v, pids) => { const out = {}; for (const pid of pids || []) { const n = Math.round(Number(v && v[pid])); out[pid] = n === 1 || n === 3 ? n : 2; } return out; };
export const DEFAULT_SLOTS = [{ from: '10:00', to: '15:00', count: 1 }, { from: '15:00', to: '20:30', count: 1 }];
export function buildPlan({ dates = [], slots = [], people = [], weights = {}, avail = {}, existing = [], isHoliday = isNoContactDay } = {}) {
  const shifts = [], gaps = [], hours = {}; for (const p of people) hours[p.pid] = 0;
  for (const e of existing) if (hours[e.pid] !== undefined) hours[e.pid] = r2(hours[e.pid] + plannedHours(e));
  const w = pid => Number(weights[pid]) || 2;
  for (const date of dates) {
    if (dowOf(date) === 6 || isHoliday(date)) continue;
    for (const sl of slots) {
      const slot = { ...sl }; if (dowOf(date) === 5 && minOf(slot.to) > FRIDAY_END) { if (minOf(slot.from) >= FRIDAY_END) continue; slot.to = '13:00'; }
      const at = { date, from: slot.from, to: slot.to };
      let need = slot.count - [...existing, ...shifts].filter(x => overlaps(x, at)).length;
      while (need > 0) {
        const all = [...existing, ...shifts];
        const free = people.filter(p => covers(avail[p.pid], date, slot.from, slot.to) && !all.some(x => x.pid === p.pid && overlaps(x, at)));
        if (!free.length) break;
        free.sort((a, b) => hours[a.pid] / w(a.pid) - hours[b.pid] / w(b.pid) || w(b.pid) - w(a.pid) || a.name.localeCompare(b.name, 'he'));
        const p = free[0], sh = { kind: 'rep', pid: p.pid, date, from: slot.from, to: slot.to };
        shifts.push(sh); hours[p.pid] = r2(hours[p.pid] + plannedHours(sh)); need--;
      }
      if (need > 0) gaps.push({ date, from: slot.from, to: slot.to, missing: need });
    }
  }
  return { shifts, gaps, hours };
}
/* 05/12 hostesses: one event = one shift, so the plan goes by event. An event that still misses hostesses gets the free
   hostess with the lowest load (events she already has in the window ÷ her priority 1–3). Never one who marked the day
   as not available, never the same hostess on two events of one day, never one who is already on the event.
   events = [{tok8, date, name, city, need, assigned:[phone]}] · existing = hostess shifts {pid, date, id} · → {assign, gaps, load} */
export function buildHostPlan({ events = [], people = [], weights = {}, avail = {}, existing = [] } = {}) {
  const assign = [], gaps = [], load = {}; for (const p of people) load[p.pid] = 0;
  for (const e of existing) if (load[e.pid] !== undefined) load[e.pid]++;
  const w = pid => Number(weights[pid]) || 2;
  const list = [...events].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : String(a.tok8).localeCompare(String(b.tok8))));
  for (const ev of list) {
    const have = new Set((ev.assigned || []).map(ph => 'h' + ph));
    let need = Math.max(0, Math.min(12, Math.round(Number(ev.need) || 0)) - have.size);
    while (need > 0) {
      const all = [...existing, ...assign.map(a => ({ kind: 'hostess', pid: a.pid, date: a.date, id: a.tok8 + ':' + a.pid.slice(1) }))];
      const free = people.filter(p => !have.has(p.pid) && !conflictsOf({ kind: 'hostess', id: ev.tok8 + ':' + p.pid.slice(1), pid: p.pid, date: ev.date, from: '', to: '' }, { avail: avail[p.pid], others: all }).length);
      if (!free.length) break;
      free.sort((a, b) => load[a.pid] / w(a.pid) - load[b.pid] / w(b.pid) || w(b.pid) - w(a.pid) || a.name.localeCompare(b.name, 'he'));
      const p = free[0]; assign.push({ pid: p.pid, tok8: ev.tok8, date: ev.date, name: String(ev.name || ''), city: String(ev.city || '') }); have.add(p.pid); load[p.pid]++; need--;
    }
    if (need > 0) gaps.push({ tok8: ev.tok8, date: ev.date, name: String(ev.name || ''), missing: need });
  }
  return { assign, gaps, load };
}
/* a rep's month: closed shifts that START in the month (Israel time) + the open one, capped like callers.js.
   shifts = [{in, out}] ms · open = {in} | null */
export function repMonth(shifts, open, month, now = Date.now()) {
  const rows = [];
  for (const s of shifts || []) { const c = closeShift(s.in, s.out); if (ilMonth(c.in) !== month) continue; rows.push({ in: c.in, out: c.out, date: ilDay(c.in), from: ilHm(c.in), to: ilHm(c.out), hours: hoursOf(c.ms), capped: c.capped, by: String(s.by || '') }); }
  const on = open && Number(open.in) ? Number(open.in) : 0;
  if (on && ilMonth(on) === month) rows.push({ in: on, out: 0, date: ilDay(on), from: ilHm(on), to: '', hours: hoursOf(Math.min(Math.max(0, now - on), MAX_SHIFT_MS)), open: true, by: '' });
  rows.sort((a, b) => a.in - b.in);
  return { rows, shifts: rows.length, hours: r2(rows.reduce((n, r) => n + r.hours, 0)) };
}
/* what was earned and where the month is heading.
   pay = {mode:'hour'|'event', rate} · worked / planned = [{hours}] (one row per shift or event).
   A planned hostess event with no hours yet is priced at eventHours when she is paid by the hour (an estimate). */
export function earnings(pay, worked, planned, { eventHours = 0 } = {}) {
  const p = normPay(pay), amt = h => (p.mode === 'hour' ? r2(h * p.rate) : p.rate);
  const earned = r2((worked || []).reduce((n, w) => n + (p.rate ? amt(Number(w.hours) || 0) : 0), 0));
  let estimate = false, ahead = 0;
  for (const s of planned || []) { let h = Number(s.hours) || 0; if (!h && p.mode === 'hour' && eventHours) { h = eventHours; estimate = true; } ahead += p.rate ? amt(h) : 0; }
  return { mode: p.mode, rate: p.rate, earned, planned: r2(ahead), on_track: r2(earned + ahead), estimate, missing_rate: !p.rate };
}
/* is a planned rep shift still ahead of now? (a later day of this month, or today and not started) */
export const stillAhead = (s, today, nowHm) => s.date > today || (s.date === today && minOf(s.from) > minOf(nowHm));
/* 29/12 (Richard: "לוח שבועי: בוקר / צהריים / ערב למוקד"): the three call-centre shifts of a day. The hours are the owner's
   (crewcfg.shifts); a shift with bad hours falls back to its default. */
export const SHIFT_IDS = ['m', 'n', 'e'];
export const SHIFT_HE = { m: 'בוקר', n: 'צהריים', e: 'ערב' };
export const DEFAULT_SHIFTS = { m: { from: '09:00', to: '13:00' }, n: { from: '13:00', to: '17:00' }, e: { from: '17:00', to: '21:00' } };
export function normShifts(v) {
  const out = {};
  for (const id of SHIFT_IDS) { const x = v && v[id], from = normHm(x && x.from), to = normHm(x && x.to); out[id] = from && to && minOf(to) > minOf(from) ? { from, to } : { ...DEFAULT_SHIFTS[id] }; }
  return out;
}
export const normCfg = c => ({ manager_sees_pay: !!(c && c.manager_sees_pay === true), event_hours: Math.max(1, Math.min(16, Number(c && c.event_hours) || 6)), shifts: normShifts(c && c.shifts) });
/* which of the three shifts the phones are open for on a date: none on Saturday or a holiday; on Friday only one that ends by 13:00 */
export function openShifts(date, shifts, isHoliday = isNoContactDay) {
  const d = dowOf(date); if (d === 6 || isHoliday(date)) return [];
  return SHIFT_IDS.filter(id => d !== 5 || minOf(shifts[id].to) <= FRIDAY_END);
}
export const shiftGrid = (dates, shifts, isHoliday = isNoContactDay) => ({ slots: SHIFT_IDS.map(id => ({ id, he: SHIFT_HE[id], from: shifts[id].from, to: shifts[id].to })), days: dates.map(date => ({ date, open: openShifts(date, shifts, isHoliday) })) });
/* an agent's answer to the weekly link → one availability exception per date: the hours of the shifts she tapped, or "off"
   when she tapped none. picks = {date: ['m','e']}. Only dates the phones are open on are written. Pure. → {avail, can} */
export function planRepWeek(cur, picks, { today, shifts, isHoliday = isNoContactDay } = {}) {
  let avail = normAvail(cur, today); const can = {};
  for (const date of Object.keys(picks || {}).filter(validDate).sort().slice(0, 14)) {
    if (date < today || date > addDays(today, 13)) continue;
    const open = openShifts(date, shifts, isHoliday); if (!open.length) continue;
    const mine = open.filter(id => (Array.isArray(picks[date]) ? picks[date] : []).map(String).includes(id));
    const r = planAvail(avail, { date, value: mine.length ? mine.map(id => shifts[id]) : 'off' }, today);
    if (r.ok) { avail = r.avail; can[date] = mine; }
  }
  return { avail, can };
}

/* ── §6 I/O ───────────────────────────────────────────────────────────────── */
const pj = v => { try { return JSON.parse(v); } catch { return null; } };
const kvJson = async (env, k) => pj((await env.RATE.get(k).catch(() => null)) || 'null');
const SID_RE = /^[0-9a-f]{24}$/, PID_RE = /^[hr]9725\d{8}$/, TOK8_RE = /^[0-9a-f]{8}$/;
const rid = () => [...crypto.getRandomValues(new Uint8Array(6))].map(b => b.toString(16).padStart(2, '0')).join('');
const clean = (v, n) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, n);

/* → {role, pid, phone, name, email} or null. See the header: the channel decides. */
export async function whoIs(request, env, body) {
  const b = body || {};
  if (b.s !== undefined && b.s !== null && b.s !== '') {
    const sid = String(b.s).toLowerCase(); if (!SID_RE.test(sid)) return null;
    const phone = await env.RATE.get('staffsid:' + sid).catch(() => null); const st = phone ? await kvJson(env, 'staff:' + phone) : null;
    return st ? { role: 'hostess', pid: 'h' + phone, phone, name: String(st.name || ''), email: '' } : null;
  }
  if (!isAdmin(env, b.admin_key)) return null;
  const email = normEmail(request.headers.get('x-ishur-user') || '');
  if (!email) return { role: 'owner', pid: '', phone: '', name: 'מנהל', email: '' };
  const user = (await getUser(env, email)) || SEED_USERS.find(u => u.email === email) || null;
  if (user && user.active === false) return null;
  const name = String((user && user.name) || email.split('@')[0]);
  if (user && user.role === 'owner') return { role: 'owner', pid: '', phone: '', name, email };
  if ((await rolesOf(env, user || email)).includes('admin')) return { role: 'manager', pid: '', phone: '', name, email };
  const callers = await kvPrefix(env, 'caller:');
  for (const [phone, v] of Object.entries(callers)) { const c = pj(v); if (c && c.active !== false && normEmail(c.email) === email) return { role: 'rep', pid: 'r' + phone, phone, name: String(c.name || name), email }; }
  return null;
}
export async function people(env) {
  const [st, ca] = await Promise.all([kvPrefix(env, 'staff:'), kvPrefix(env, 'caller:')]);
  const out = [];
  for (const [phone, v] of Object.entries(st)) { const x = pj(v); if (x && x.name && /^9725\d{8}$/.test(phone)) out.push({ pid: 'h' + phone, role: 'hostess', phone, name: String(x.name), g: x.g === 'm' ? 'm' : 'f' }); }
  for (const [phone, v] of Object.entries(ca)) { const x = pj(v); if (x && x.name && x.active !== false && /^9725\d{8}$/.test(phone)) out.push({ pid: 'r' + phone, role: 'rep', phone, name: String(x.name), g: 'f' }); }
  /* 29/12 (Richard: "שלו מופיעה פעמיים… שהכל יהיה מסודר"): one human can be a hostess AND an agent. Each row says which roles the
     same phone holds, so the screens show ONE person with her roles. `unpaid` = the owners (Richard's rule 29/12: their shifts cost 0). */
  const roles = {}; for (const p of out) (roles[p.phone] = roles[p.phone] || []).push(p.role);
  let unpaid = []; try { unpaid = JSON.parse((await env.RATE.get('cfg:unpaid_staff')) || '[]'); } catch {}
  const free = new Set([OWNER_PHONE, ...(Array.isArray(unpaid) ? unpaid.map(String) : [])]);
  for (const p of out) { p.roles = roles[p.phone]; if (free.has(p.phone)) p.unpaid = true; }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'he') || a.phone.localeCompare(b.phone) || a.role.localeCompare(b.role));
}
/* availability as stored + the dates the hostess screen (calendar.html) marked "cannot work" */
async function availOf(env, pid, today) {
  const a = normAvail(await kvJson(env, 'crewavail:' + pid), today);
  if (pid[0] === 'h') for (const date of (await kvJson(env, 'hostunavail:' + pid.slice(1))) || []) if (validDate(date) && a.ex[date] !== 'on' && !Array.isArray(a.ex[date])) a.ex[date] = 'off';
  return a;
}
async function saveAvail(env, pid, avail, today) {
  const a = normAvail(avail, today);
  if (pid[0] === 'h') {   /* a hostess's full days off live in the key the hostess screen reads and writes */
    const off = Object.keys(a.ex).filter(d => a.ex[d] === 'off').sort().slice(0, 200), k = 'hostunavail:' + pid.slice(1);
    if (off.length) await env.RATE.put(k, JSON.stringify(off), { expirationTtl: 500 * 86400 }); else await env.RATE.delete(k);
    for (const d of off) delete a.ex[d];
  }
  await env.RATE.put('crewavail:' + pid, JSON.stringify(a), { expirationTtl: 3 * 365 * 86400 });
}
/* 29/12 the weekly link (recruit.js handleWeek), an agent's part. crewavail:r<phone> is what the planner already reads, so
   nothing else changes; repweek:<phone> = {week, at, can:{date:[shift ids]}} is what the team sees ("she answered"). */
export async function saveRepWeek(env, phone, picks, { now = Date.now(), week = '' } = {}) {
  const today = ilDay(now), cfg = normCfg(await kvJson(env, 'crewcfg')), pid = 'r' + phone;
  const plan = planRepWeek(await kvJson(env, 'crewavail:' + pid), picks, { today, shifts: cfg.shifts });
  if (!Object.keys(plan.can).length) return null;
  await saveAvail(env, pid, plan.avail, today);
  const rec = { week: validDate(week) ? week : Object.keys(plan.can)[0], at: new Date(now).toISOString(), can: plan.can };
  await env.RATE.put('repweek:' + phone, JSON.stringify(rec), { expirationTtl: 60 * 86400 });
  return rec;
}
/* 29/12 night (Richard: "מוקדנית ממלאת זמינות יומית, לא תאריכי אירועים"): the application form asks an agent which of the
   three shifts she can work on each weekday. When she is recruited that answer becomes her weekly pattern here, so the planner
   starts with it. days = {dow: ['m','n','e']} (0 = Sunday … 5 = Friday; a day with nothing = she cannot);
   parts = {date: 'm' | 'e' | 'all'} = a date she marked "not in the morning / not in the evening / not at all". Pure. */
export function repDefaults(days, parts, { today, shifts } = {}) {
  const ids = d => SHIFT_IDS.filter(id => (Array.isArray((days || {})[d]) ? days[d] : []).includes(id));
  const slot = list => (list.length ? list.map(id => shifts[id]) : 'off');
  const raw = { weekly: {}, ex: {} };
  for (let d = 0; d < 7; d++) raw.weekly[d] = d === 6 ? 'off' : slot(ids(d));
  for (const date of Object.keys(parts || {}).filter(validDate).sort().slice(0, 60)) { if (date < today) continue; const p = parts[date], mine = ids(dowOf(date));
    raw.ex[date] = p === 'all' ? 'off' : slot(mine.filter(id => (p === 'm' ? id !== 'm' : p === 'e' ? id !== 'e' : true))); }
  return normAvail(raw, today);
}
/* written once: a pattern she or the team already set is never replaced */
export async function saveRepDefaults(env, phone, days, parts, { now = Date.now() } = {}) {
  if (!days || typeof days !== 'object' || await kvJson(env, 'crewavail:r' + phone)) return null;
  const today = ilDay(now), cfg = normCfg(await kvJson(env, 'crewcfg')), a = repDefaults(days, parts, { today, shifts: cfg.shifts });
  await saveAvail(env, 'r' + phone, a, today);
  return a;
}
/* the three shifts with the owner's hours, for the public form (no person, no date) */
export async function formShifts(env) { const cfg = normCfg(await kvJson(env, 'crewcfg')); return SHIFT_IDS.map(id => ({ id, he: SHIFT_HE[id], from: cfg.shifts[id].from, to: cfg.shifts[id].to })); }
export async function repWeekGrid(env, dates, now = Date.now()) {
  const today = ilDay(now), cfg = normCfg(await kvJson(env, 'crewcfg'));
  return shiftGrid((Array.isArray(dates) ? dates : []).map(String).filter(validDate).filter(d => d >= today && d <= addDays(today, 13)).sort().slice(0, 14), cfg.shifts);
}
const monthsBetween = (from, to) => { const out = []; let m = from.slice(0, 7); while (m <= to.slice(0, 7) && out.length < 4) { out.push(m); const [y, mo] = m.split('-').map(Number); m = new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 7); } return out; };
async function repPlanned(env, from, to) {
  const out = [];
  for (const m of monthsBetween(from, to)) for (const s of (await kvJson(env, 'crewshift:' + m)) || []) if (s && s.date >= from && s.date <= to) out.push({ kind: 'rep', id: String(s.id), pid: String(s.pid), date: s.date, from: s.from, to: s.to, note: String(s.note || '') });
  return out;
}
/* every hostess shift (one per hostess per event), through the index key hostess-pay.js keeps */
async function hostessShifts(env, from, to) {
  const ids = ((await kvJson(env, 'hostshiftidx')) || []).filter(id => /^[0-9a-f]{8}:9725\d{8}$/.test(String(id))), out = [];
  await Promise.all(ids.map(async id => { const s = await kvJson(env, 'hostshift:' + id); if (!s || !validDate(s.date) || s.date < from || s.date > to) return; const [tok8, phone] = id.split(':');
    out.push({ kind: 'hostess', id, tok8, pid: 'h' + phone, date: s.date, from: normHm(s.in), to: normHm(s.out), name: String(s.name || ''), city: String(s.city || '') }); }));
  return out;
}
async function repWorked(env, month) {
  const out = []; let cursor;
  for (let i = 0; i < 5; i++) { const page = await env.RATE.list({ prefix: 'callshiftlog:' + month + ':', cursor, limit: 1000 }).catch(() => null); if (!page) break;
    for (const k of page.keys || []) { const p = k.name.split(':'), m = k.metadata || {}; out.push({ phone: p[2], in: Number(m.in) || Number(p[3]) || 0, out: Number(m.out) || 0, by: String(m.by || '') }); }
    if (page.list_complete) break; cursor = page.cursor; }
  return out;
}
async function audit(env, month, line) {
  const k = 'crewaudit:' + month, cur = (await kvJson(env, k)) || [];
  cur.push(line); await env.RATE.put(k, JSON.stringify(cur.slice(-500)), { expirationTtl: 7 * 365 * 86400 });
}
const sortShifts = list => list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : minOf(a.from) - minOf(b.from)));

/* one person's month: hours, rows, and (only when `withPay`) the pay block */
export async function monthOf(env, person, month, ctx, withPay) {
  const { today, nowHm, now, cfg } = ctx, phone = person.phone;
  let rows, hours, pay, worked, planned;
  if (person.role === 'rep') {
    /* what this request just changed is laid over the listing (KV list() lags its own writes): removed first, then the new rows */
    const fresh = ctx.fresh || {}, gone = new Set((fresh.gone || []).filter(x => x.phone === phone).map(x => x.in)), added = (fresh.shift || []).filter(x => x.phone === phone);
    const logs = (ctx.repLog || (ctx.repLog = await repWorked(env, month))).filter(s => s.phone === phone && !gone.has(s.in) && !added.some(a => a.in === s.in)).concat(added);
    const open = await kvJson(env, 'callshift:' + phone);
    const m = repMonth(logs, open, month, now); hours = m.hours;
    rows = m.rows.map(({ by, ...r }) => ({ ...r, manual: by.startsWith('fix:') }));   /* who corrected it is in the audit list the leads see, not on her row */
    const plan = (ctx.repPlan || (ctx.repPlan = await repPlanned(env, month + '-01', monthEnd(month)))).filter(s => s.pid === person.pid && stillAhead(s, today, nowHm));
    worked = rows.map(r => ({ hours: r.hours })); planned = plan.map(s => ({ hours: plannedHours(s) }));
    pay = normPay(await kvJson(env, 'crewpay:' + phone));
  } else {
    const data = ctx.hostPay || (ctx.hostPay = await payData(env, { month, kvPrefix, fresh: ctx.hostFresh || {} }));
    const mine = data.shifts.filter(s => s.phone === phone); pay = data.pay[phone] || normPay(null);
    const done = s => s.date < today || (s.date === today && s.hours > 0);
    rows = mine.map(s => ({ id: s.id, tok8: s.tok8, date: s.date, from: s.in, to: s.out, hours: s.hours, event: s.event, city: s.city, manual: s.in_manual || s.out_manual, ahead: !done(s) }));
    hours = r2(mine.reduce((n, s) => n + s.hours, 0));
    worked = mine.filter(done).map(s => ({ hours: s.hours })); planned = mine.filter(s => !done(s)).map(s => ({ hours: s.hours }));
  }
  const out = { pid: person.pid, role: person.role, name: person.name, month, hours, shifts: rows.length, rows };
  if (withPay) out.pay = earnings(pay, worked, planned, { eventHours: person.role === 'hostess' ? cfg.event_hours : 0 });
  return out;
}

/* ── 29/12 attendance (Richard: "נוכחות: כמה הייתה זמינה, כמה דיברה, מה עשתה; דיילת: מתי הגיעה, מיקום, תמונה") ──
   One week, read only. An agent's day: how long her shift was open (callshiftlog + the open shift), how long she talked
   and how many calls (cctalk, kept per day), how many actions she did in the system and the worded ones (act: rows of
   her user). A hostess's event: her reports (stafflog). No address of a device is kept anywhere, so none is shown. */
export const LOW_TALK = 0.25, LOW_TALK_MIN_S = 3600;
/* "most of the shift without calls": she was available more than an hour and talked less than a quarter of it. Pure. */
export const lowTalk = (availS, talkS) => availS > LOW_TALK_MIN_S && talkS < availS * LOW_TALK;
async function actsOfDay(env, day) {
  const by = {}; let cursor;
  for (let i = 0; i < 5; i++) { const page = await env.RATE.list({ prefix: 'act:' + day + ':', cursor, limit: 1000 }).catch(() => null); if (!page) break;
    for (const k of page.keys || []) { const m = k.metadata || {}; if (!m.u) continue; const row = by[m.u] = by[m.u] || { n: 0, log: [] }; row.n++; if (m.m && row.log.length < 60) row.log.push({ t: ilHm(Number(k.name.split(':')[2]) || 0), a: String(m.a || '').slice(0, 240) }); }
    if (page.list_complete) break; cursor = page.cursor; }
  return by;
}
export async function attendance(env, ppl, from, ctx) {
  const { now, today } = ctx, to = addDays(from, 6), dates = []; for (let i = 0; i < 7; i++) dates.push(addDays(from, i));
  const live = dates.filter(d => d <= today);
  const acts = {}; await Promise.all(live.map(async d => { acts[d] = await actsOfDay(env, d); }));
  const logs = []; for (const m of monthsBetween(from, to)) logs.push(...await repWorked(env, m));
  const reps = [];
  for (const p of ppl.filter(x => x.role === 'rep')) {
    const rec = (await kvJson(env, 'caller:' + p.phone)) || {}, email = normEmail(rec.email || ''), open = await kvJson(env, 'callshift:' + p.phone), days = {}, tot = { avail: 0, talk: 0, calls: 0, acts: 0 };
    const mine = logs.filter(s => s.phone === p.phone).map(s => { const c = closeShift(s.in, s.out); return { in: c.in, out: c.out, ms: c.ms }; });
    if (open && Number(open.in)) mine.push({ in: Number(open.in), out: 0, ms: Math.min(Math.max(0, now - Number(open.in)), MAX_SHIFT_MS), open: true });
    await Promise.all(live.map(async d => {
      const sh = mine.filter(s => ilDay(s.in) === d).sort((a, b) => a.in - b.in), talk = (await kvJson(env, `cctalk:${p.phone}:${d}`)) || {}, a = (email && acts[d][email]) || { n: 0, log: [] };
      const avail = Math.round(sh.reduce((n, s) => n + s.ms, 0) / 1000), t = Math.max(0, Math.round(Number(talk.s) || 0)), calls = Math.max(0, Math.round(Number(talk.n) || 0));
      if (!sh.length && !t && !calls && !a.n) return;
      days[d] = { avail, talk: t, calls, acts: a.n, low: lowTalk(avail, t), open: sh.some(s => s.open), shifts: sh.map(s => ({ from: ilHm(s.in), to: s.out ? ilHm(s.out) : '' })), log: a.log.slice().sort((x, y) => (x.t < y.t ? -1 : 1)) };
      tot.avail += avail; tot.talk += t; tot.calls += calls; tot.acts += a.n;
    }));
    reps.push({ pid: p.pid, name: p.name, login: !!email, days, tot });
  }
  /* hostesses: every event she was put on in the week, with what she reported (or that she did not) */
  const reports = {}; await Promise.all(live.map(async d => { const page = await env.RATE.list({ prefix: 'stafflog:' + d + ':', limit: 1000 }).catch(() => null);
    for (const k of (page && page.keys) || []) { const q = k.name.split(':'), m = k.metadata || {}; (reports[q[3]] = reports[q[3]] || []).push({ day: q[1], ts: Number(q[2]) || 0, k: String(m.k || 'note'), t: String(m.t || m.at || ''), at: String(m.at || ''), x: String(m.x || ''), tok8: String(m.tok || '').slice(0, 8), ev: String(m.ev || ''), img: !!m.img, lat: m.lat ?? null, lon: m.lon ?? null, acc: m.acc ?? null }); } }));
  const shifts = await hostessShifts(env, from, to), hosts = [];
  for (const p of ppl.filter(x => x.role === 'hostess')) {
    const mine = (reports[p.phone] || []).sort((a, b) => a.ts - b.ts), events = [], seen = new Set();
    const rowOf = async (date, tok8, name, city) => {
      const rs = mine.filter(r => r.day === date && (!tok8 || !r.tok8 || r.tok8 === tok8)), arr = rs.find(r => r.k === 'arrive'), lv = rs.filter(r => r.k === 'leave').pop(), pic = rs.find(r => r.img && r.k === 'arrive') || rs.find(r => r.img);
      const loc = rs.find(r => r.lat != null && r.lon != null && r.k === 'arrive') || rs.find(r => r.lat != null && r.lon != null);
      return { date, tok8, event: name, city, arrive: arr ? arr.t : '', leave: lv ? lv.t : '', located: !!loc, photo: pic ? await staffPhotoPath(env, pic.day, pic.ts, p.phone) : '',
        tech: rs.map(r => ({ kind: r.k, said: r.t, received: r.at, text: r.x, ...(r.lat != null && r.lon != null ? { lat: r.lat, lon: r.lon, acc: r.acc } : {}) })) };
    };
    for (const s of shifts.filter(x => x.pid === p.pid && x.date <= today).sort((a, b) => (a.date < b.date ? -1 : 1))) { seen.add(s.date + s.tok8); events.push(await rowOf(s.date, s.tok8, s.name, s.city)); }
    for (const r of mine) { const k = r.day + r.tok8; if (seen.has(k) || [...seen].some(x => x.startsWith(r.day))) continue; seen.add(k); events.push(await rowOf(r.day, r.tok8, r.ev, '')); }
    if (events.length) hosts.push({ pid: p.pid, name: p.name, events: events.sort((a, b) => (a.date < b.date ? -1 : 1)) });
  }
  return { from, to, dates, reps, hosts };
}

/* ── 29/12 payroll (Richard: "לסמן ששולם, מתי, איך, אסמכתה; כמה מגיע, כמה שולם, כמה פתוח") ──
   An agent's month is marked paid in one record, read by its key: crewpaid:<pid>:<YYYY-MM> = {amount, date, method, ref, at, by}.
   The amount is what she had earned at that moment; hours added later show as an open balance. A hostess keeps the
   per-shift mark she always had (hostess-pay.js), added up here; since 29/12 evening her month can be marked paid in the
   same record too, and what counts as paid is the larger of the two (the same money is never counted twice).
   The owners (unpaid) are not in payroll. */
export const PAY_METHODS = ['transfer', 'bit', 'cash', 'invoice'];
export const PAY_METHOD_HE = { transfer: 'העברה', bit: 'ביט', cash: 'מזומן', invoice: 'כנגד חשבונית' };
export const balanceOf = (owed, paid) => ({ owed: r2(owed), paid: r2(paid), open: r2(Math.max(0, owed - paid)) });
const paidKey = (pid, month) => `crewpaid:${pid}:${month}`;
const normPaid = v => (v && typeof v === 'object' && Number.isFinite(Number(v.amount)) ? { amount: r2(Number(v.amount)), date: validDate(v.date) ? v.date : '', method: PAY_METHODS.includes(v.method) ? v.method : 'transfer', method_he: PAY_METHOD_HE[PAY_METHODS.includes(v.method) ? v.method : 'transfer'], ref: String(v.ref || '').slice(0, 80), at: String(v.at || '') } : null);
/* what counts as paid: an agent, her month mark; a hostess, her month mark or the shifts marked one by one, the larger */
const paidSum = (p, paid, ctx) => Math.max(paid ? paid.amount : 0, p.role === 'rep' ? 0 : ((ctx.hostPay && ctx.hostPay.shifts) || []).filter(s => s.phone === p.phone && s.paid).reduce((n, s) => n + (Number(s.amount) || 0), 0));
/* one row of the hours list, as payroll sees it (only ever called for who sees pay) */
async function payrollOf(env, p, row, month, ctx) {
  if (p.unpaid) { delete row.pay; row.unpaid = true; return row; }
  if (!row.pay) return row;
  const paid = normPaid(await kvJson(env, paidKey(p.pid, month))); if (paid) row.paid = paid;
  row.balance = balanceOf(row.pay.earned, paidSum(p, paid, ctx));
  return row;
}

/* after a correction: that person's month with the change already in it (KV list() lags its own writes) */
async function freshMonth(env, me, pid, month, ctx) {
  const p = (await people(env)).find(x => x.pid === pid); if (!p) return null;
  return monthOf(env, p, month, ctx, can(me.role, 'pay.all', { managerSeesPay: ctx.cfg.manager_sees_pay }));
}

/* action → the permission it needs (`own`: for herself; `any`: for someone else) and what it does */
const ACTIONS = {
  read: async (env, me, b, ctx) => {
    const view = String(b.view || 'week'), { today, cfg } = ctx, seesPay = can(me.role, 'pay.all', { managerSeesPay: cfg.manager_sees_pay });
    const lead = can(me.role, 'team.view');
    if (view === 'week') {
      if (!can(me.role, 'week.own')) return null;
      const from = today, to = addDays(today, 13);
      const days = []; for (let i = 0; i < 14; i++) { const date = addDays(today, i); days.push({ date, dow: dowOf(date), holiday: isNoContactDay(date) }); }
      if (lead) { const [ppl, rep, host] = await Promise.all([people(env), repPlanned(env, from, to), hostessShifts(env, from, to)]);
        const open = {}; await Promise.all(ppl.filter(p => p.role === 'rep').map(async p => { const o = await kvJson(env, 'callshift:' + p.phone); if (o && o.in) open[p.pid] = { since: Number(o.in) }; }));
        return { view, days, people: ppl.map(({ pid, role, name }) => ({ pid, role, name })), shifts: sortShifts([...rep, ...host]), on_shift: open }; }
      const all = me.role === 'rep' ? await repPlanned(env, from, to) : await hostessShifts(env, from, to);
      const out = { view, days, shifts: sortShifts(all.filter(s => s.pid === me.pid)), avail: await availOf(env, me.pid, today) };
      if (me.role === 'rep') { const o = await kvJson(env, 'callshift:' + me.phone); out.on_shift = o && o.in ? { since: Number(o.in) } : null; }
      return out;
    }
    if (view === 'avail') {
      const pid = lead ? String(b.pid || '') : me.pid;
      if (!(lead ? can(me.role, 'avail.any') : can(me.role, 'avail.own')) || !PID_RE.test(pid)) return null;
      if (lead && !(await people(env)).some(p => p.pid === pid)) return null;
      return { view, pid, avail: await availOf(env, pid, today) };
    }
    if (view === 'hours') {
      const month = MONTH_RE.test(String(b.month || '')) ? b.month : today.slice(0, 7);
      const log = ((await kvJson(env, 'crewaudit:' + month)) || []);
      if (!lead) { if (!can(me.role, 'hours.own')) return null;
        const mine = await monthOf(env, me, month, ctx, can(me.role, 'pay.own'));
        return { view, month, mine, audit: log.filter(a => a.pid === me.pid).map(({ at, date, was, now, reason }) => ({ at, date, was, now, reason })) }; }
      if (!can(me.role, 'hours.all')) return null;
      const ppl = await people(env), list = [], owner = can(me.role, 'pay.rates');
      for (const p of ppl) { const row = await monthOf(env, p, month, ctx, seesPay); row.roles = p.roles;
        if (seesPay) await payrollOf(env, p, row, month, ctx);
        if (owner && await docMeta(env, p.pid)) row.doc = true;   /* the agreement is the owner's to open */
        list.push(row); }
      return { view, month, people: list, audit: log.slice(-100).reverse(), sees_pay: seesPay, ...(seesPay ? { methods: PAY_METHODS.map(id => ({ id, he: PAY_METHOD_HE[id] })) } : {}) };
    }
    if (view === 'attend') {
      if (!can(me.role, 'attend.view')) return null;
      const from = weekStart(validDate(b.from) && b.from <= today ? b.from : today);
      return { view, ...(await attendance(env, await people(env), from, ctx)) };
    }
    if (view === 'calendar' || view === 'team') {
      if (!lead) return null;
      const from = validDate(b.from) ? b.from : weekStart(today); let to = validDate(b.to) && b.to >= from ? b.to : addDays(from, 6); if (to > addDays(from, 41)) to = addDays(from, 41);
      const ppl = await people(env), [rep, host] = await Promise.all([repPlanned(env, from, to), hostessShifts(env, from, to)]);
      const shifts = sortShifts([...rep, ...host]), avail = {}, av = {};
      for (const p of ppl) { av[p.pid] = await availOf(env, p.pid, today); avail[p.pid] = {}; for (let d = from; d <= to; d = addDays(d, 1)) { const x = availOn(av[p.pid], d); if (x.state !== 'free') avail[p.pid][d] = { state: x.state, ranges: x.ranges }; } }
      for (const s of shifts) s.flags = conflictsOf(s, { avail: av[s.pid], others: shifts });
      const days = []; for (let d = from; d <= to; d = addDays(d, 1)) days.push({ date: d, dow: dowOf(d), holiday: isNoContactDay(d), rep_closed: dowOf(d) === 6 || isNoContactDay(d) });
      const out = { view, from, to, days, people: ppl.map(({ pid, role, name, phone, roles, unpaid }) => ({ pid, role, name, phone, roles, ...(unpaid && seesPay ? { unpaid: true } : {}) })), shifts, avail };   /* the owners' mark goes only to who sees pay */
      /* 29/12 the week board: the three shifts with the owner's hours, and who ANSWERED the weekly link for which day
         (no exception on a day means "free" in the planner, so only an answer can say "she said she can") */
      if (view === 'calendar') { out.slots = shiftGrid([], cfg.shifts).slots; out.said = {};
        await Promise.all(ppl.map(async p => { const w = await kvJson(env, (p.role === 'rep' ? 'repweek:' : 'hostweek:') + p.phone); if (!w || !w.can) return; const m = {};
          if (p.role === 'rep') { for (const [date, ids] of Object.entries(w.can)) if (date >= from && date <= to && Array.isArray(ids)) m[date] = ids.filter(id => SHIFT_IDS.includes(id)); }
          else { for (const date of Array.isArray(w.can) ? w.can : []) if (date >= from && date <= to) m[date] = ['day']; for (const date of Array.isArray(w.off) ? w.off : []) if (date >= from && date <= to) m[date] = []; }
          if (Object.keys(m).length) out.said[p.pid] = m; })); }
      if (view === 'team' && can(me.role, 'pay.rates')) { out.docs = {}; for (const p of ppl) { const d = await docMeta(env, p.pid); if (d) out.docs[p.pid] = d; } }
      if (view === 'team' && seesPay) { out.pay = {}; for (const p of ppl) out.pay[p.pid] = normPay(await kvJson(env, (p.role === 'rep' ? 'crewpay:' : 'hostpay:') + p.phone)); }
      return out;
    }
    if (view === 'settings') return can(me.role, 'settings.owner') ? { view, cfg } : null;
    return null;
  },
  'avail-set': async (env, me, b, ctx) => {
    const lead = can(me.role, 'avail.any'), pid = lead ? String(b.pid || '') : me.pid;
    if (!(lead || can(me.role, 'avail.own')) || !PID_RE.test(pid)) return null;
    if (lead && !(await people(env)).some(p => p.pid === pid)) return null;
    const plan = planAvail(await availOf(env, pid, ctx.today), b.patch, ctx.today);
    if (!plan.ok) return { ok: false, error: plan.error };
    await saveAvail(env, pid, plan.avail, ctx.today);
    return { pid, avail: plan.avail };
  },
  clock: async (env, me, b, ctx) => {
    if (!can(me.role, 'clock.self')) return null;
    /* 05/12 Richard: the phones are closed from Friday 13:00 until Sunday, and on a holiday. Going off shift is always allowed. */
    if (b.on && (dowOf(ctx.today) === 6 || (dowOf(ctx.today) === 5 && minOf(ctx.nowHm) >= FRIDAY_END) || isNoContactDay(ctx.today))) return { ok: false, error: 'closed' };
    const r = await clock(env, me.phone, !!b.on, me.email || 'crew', ctx.now);
    return { on_shift: b.on ? { since: Number(r.in) } : null, closed: r.closed ? { in: r.closed.in, out: r.closed.out, hours: hoursOf(r.closed.ms) } : null };
  },
  'shift-set': async (env, me, b, ctx) => {
    if (!can(me.role, 'shift.assign')) return null;
    const s = { kind: 'rep', id: rid(), pid: String(b.pid || ''), date: String(b.date || ''), from: normHm(b.from), to: normHm(b.to), note: clean(b.note, 80) };
    if (!/^r9725\d{8}$/.test(s.pid) || !(await people(env)).some(p => p.pid === s.pid)) return { ok: false, error: 'unknown-person' };
    const err = shiftError(s); if (err) return { ok: false, error: err };
    if (s.date < ctx.today) return { ok: false, error: 'past-date' };
    const k = 'crewshift:' + s.date.slice(0, 7), cur = ((await kvJson(env, k)) || []).filter(x => x && x.id);
    const flags = conflictsOf(s, { avail: await availOf(env, s.pid, ctx.today), others: cur.map(x => ({ ...x, kind: 'rep' })) });
    if (blocking(flags).length) return { ok: false, error: 'conflict', conflicts: flags };
    if (flags.length && b.force !== true) return { ok: false, error: 'confirm', conflicts: flags };
    cur.push({ id: s.id, pid: s.pid, date: s.date, from: s.from, to: s.to, note: s.note, by: me.email || me.name, at: new Date(ctx.now).toISOString() });
    await env.RATE.put(k, JSON.stringify(cur.slice(-600)), { expirationTtl: 3 * 365 * 86400 });
    return { shift: { ...s, flags } };
  },
  /* 05/12 the automatic week plan for the reps: a proposal first (nothing saved), then the manager saves it */
  'plan-build': async (env, me, b, ctx) => {
    if (!can(me.role, 'shift.assign')) return null;
    const from = validDate(b.from) ? weekStart(b.from) : weekStart(ctx.today), to = addDays(from, 6);
    const reps = (await people(env)).filter(p => p.role === 'rep'), saved = (await kvJson(env, 'crewplan')) || {};
    const slots = b.slots !== undefined ? normSlots(b.slots) : normSlots(saved.slots), weights = normWeights(b.weights !== undefined ? b.weights : saved.weights, reps.map(p => p.pid));
    const use = slots.length ? slots : DEFAULT_SLOTS;
    if (b.slots !== undefined || b.weights !== undefined) await env.RATE.put('crewplan', JSON.stringify({ slots: use, weights, by: me.email || me.name, at: new Date(ctx.now).toISOString() }));
    if (b.cfg === true) return { from, slots: use, weights };
    const avail = {}; for (const p of reps) avail[p.pid] = await availOf(env, p.pid, ctx.today);
    const dates = []; for (let d = from; d <= to; d = addDays(d, 1)) if (d >= ctx.today) dates.push(d);
    const plan = buildPlan({ dates, slots: use, people: reps, weights, avail, existing: await repPlanned(env, from, to) });
    return { from, slots: use, weights, shifts: plan.shifts, gaps: plan.gaps, hours: plan.hours };
  },
  'plan-save': async (env, me, b, ctx) => {
    if (!can(me.role, 'shift.assign')) return null;
    const ppl = await people(env), list = Array.isArray(b.shifts) ? b.shifts.slice(0, 60) : []; let saved = 0, skipped = 0; const byMonth = {}, av = {};
    for (const x of list) {
      const s = { kind: 'rep', id: rid(), pid: String((x && x.pid) || ''), date: String((x && x.date) || ''), from: normHm(x && x.from), to: normHm(x && x.to), note: '' };
      if (!/^r9725\d{8}$/.test(s.pid) || !ppl.some(p => p.pid === s.pid) || shiftError(s) || s.date < ctx.today) { skipped++; continue; }
      const m = s.date.slice(0, 7); if (!byMonth[m]) byMonth[m] = ((await kvJson(env, 'crewshift:' + m)) || []).filter(y => y && y.id);
      if (!av[s.pid]) av[s.pid] = await availOf(env, s.pid, ctx.today);
      /* the same rule as a shift set by hand, with no "anyway": a proposal never overrides an availability or a clash */
      if (conflictsOf(s, { avail: av[s.pid], others: byMonth[m].map(y => ({ ...y, kind: 'rep' })) }).length) { skipped++; continue; }
      byMonth[m].push({ id: s.id, pid: s.pid, date: s.date, from: s.from, to: s.to, note: 'שיבוץ אוטומטי', by: me.email || me.name, at: new Date(ctx.now).toISOString() }); saved++;
    }
    for (const [m, cur] of Object.entries(byMonth)) await env.RATE.put('crewshift:' + m, JSON.stringify(cur.slice(-600)), { expirationTtl: 3 * 365 * 86400 });
    return { saved, skipped };
  },
  'shift-del': async (env, me, b) => {
    if (!can(me.role, 'shift.assign')) return null;
    if (!validDate(b.date) || !/^[0-9a-f]{12}$/.test(String(b.id || ''))) return { ok: false, error: 'bad-input' };
    const k = 'crewshift:' + b.date.slice(0, 7), cur = (await kvJson(env, k)) || [], next = cur.filter(x => x && x.id !== b.id);
    if (next.length !== cur.length) { if (next.length) await env.RATE.put(k, JSON.stringify(next), { expirationTtl: 3 * 365 * 86400 }); else await env.RATE.delete(k); }
    return { removed: cur.length - next.length };
  },
  /* 05/12 the automatic plan for hostesses. The events and how many hostesses each bought come from the page (it reads them
     from /api/journal-hostess, leads only); who is already assigned is read here, never taken from the page. Nothing is saved. */
  'host-plan': async (env, me, b, ctx) => {
    if (!can(me.role, 'shift.assign')) return null;
    const from = validDate(b.from) ? b.from : weekStart(ctx.today); let to = validDate(b.to) && b.to >= from ? b.to : addDays(from, 6); if (to > addDays(from, 41)) to = addDays(from, 41);
    const hosts = (await people(env)).filter(p => p.role === 'hostess'), saved = (await kvJson(env, 'crewplan')) || {};
    const weights = normWeights(b.weights !== undefined ? b.weights : saved.host_weights, hosts.map(p => p.pid));
    if (b.weights !== undefined) await env.RATE.put('crewplan', JSON.stringify({ ...saved, host_weights: weights, host_by: me.email || me.name, host_at: new Date(ctx.now).toISOString() }));
    if (b.cfg === true) return { from, to, weights };
    const events = [];
    for (const x of Array.isArray(b.events) ? b.events.slice(0, 60) : []) {
      const tok8 = String((x && x.tok8) || ''), date = String((x && x.date) || ''), need = Math.max(0, Math.min(12, Math.round(Number(x && x.need) || 0)));
      if (!TOK8_RE.test(tok8) || !validDate(date) || date < from || date > to || date < ctx.today || !need) continue;
      events.push({ tok8, date, need, name: clean(x.name, 80), city: clean(x.city, 40), assigned: ((await kvJson(env, 'hostassign:' + tok8)) || []).filter(ph => /^9725\d{8}$/.test(String(ph))) });
    }
    const avail = {}; for (const p of hosts) avail[p.pid] = await availOf(env, p.pid, ctx.today);
    const plan = buildHostPlan({ events, people: hosts, weights, avail, existing: await hostessShifts(env, addDays(from, -28), to) });
    return { from, to, weights, assign: plan.assign, gaps: plan.gaps, load: plan.load };
  },
  /* saves a proposal through the same door as a hand assignment, with no "anyway": a clash or a day off is skipped */
  'host-plan-save': async (env, me, b, ctx) => {
    if (!can(me.role, 'shift.assign')) return null;
    let saved = 0, skipped = 0;
    for (const x of Array.isArray(b.assign) ? b.assign.slice(0, 40) : []) {
      if (!x || !validDate(String(x.date || '')) || String(x.date) < ctx.today) { skipped++; continue; }
      const r = await ACTIONS['host-assign'](env, me, { pid: x.pid, tok8: x.tok8, date: x.date, name: x.name, city: x.city, on: true }, ctx);
      if (r && r.ok !== false && Array.isArray(r.assigned)) saved++; else skipped++;
    }
    return { saved, skipped };
  },
  /* a hostess on an event: the same two keys the hostess screen writes (hostassign + the pay shift) */
  'host-assign': async (env, me, b, ctx) => {
    if (!can(me.role, 'shift.assign')) return null;
    const pid = String(b.pid || ''), tok8 = String(b.tok8 || ''), date = String(b.date || ''), on = b.on !== false;
    if (!/^h9725\d{8}$/.test(pid) || !TOK8_RE.test(tok8) || !validDate(date)) return { ok: false, error: 'bad-input' };
    const phone = pid.slice(1); if (!(await env.RATE.get('staff:' + phone).catch(() => null))) return { ok: false, error: 'unknown-person' };
    const k = 'hostassign:' + tok8, cur = new Set((await kvJson(env, k)) || []);
    /* 29/12 (Richard: "שלא יהיה אפשרות לשבץ דיילת למי שלא רכש"): the week board asks for the same rule the hostess screen
       has (index.js /api/journal-hostess): a hostess goes only on an event that bought hostesses */
    if (on && !cur.has(phone) && b.bought_only === true && !Object.keys(await kvPrefix(env, 'hostessbook:' + tok8)).length && !Object.keys(await kvPrefix(env, 'hostess:' + tok8)).length) return { ok: false, error: 'not-bought' };
    if (on && !cur.has(phone)) {
      const others = await hostessShifts(env, date, date);
      const flags = conflictsOf({ kind: 'hostess', id: tok8 + ':' + phone, pid, date, from: '', to: '' }, { avail: await availOf(env, pid, ctx.today), others });
      if (flags.length && b.force !== true) return { ok: false, error: 'confirm', conflicts: flags };
      cur.add(phone);
    } else if (!on) cur.delete(phone);
    if (cur.size) await env.RATE.put(k, JSON.stringify([...cur].slice(0, 12)), { expirationTtl: 500 * 86400 }); else await env.RATE.delete(k);
    await syncShift(env, { tok8, phone, on: cur.has(phone), date, name: clean(b.name, 80), city: clean(b.city, 40) });
    await env.RATE.put('hcaldirty', '1', { expirationTtl: 86400 }).catch(() => {});   /* 07/12 hostess calendar: the pacer syncs on its next tick */
    return { assigned: [...cur] };
  },
  /* a hand correction of worked hours, always with a reason, always written to the audit list */
  fix: async (env, me, b, ctx) => {
    if (!can(me.role, 'hours.fix')) return null;
    const pid = String(b.pid || ''), reason = clean(b.reason, 120), by = me.email || me.name;
    if (!PID_RE.test(pid)) return { ok: false, error: 'bad-input' };
    if (reason.length < 2) return { ok: false, error: 'reason-required' };
    const phone = pid.slice(1), at = new Date(ctx.now).toISOString();
    if (pid[0] === 'h') {
      const id = String(b.tok8 || '') + ':' + phone, k = 'hostshift:' + id, cur = TOK8_RE.test(String(b.tok8 || '')) ? await kvJson(env, k) : null;
      if (!cur) return { ok: false, error: 'unknown-shift' };
      const tin = normHm(b.in), tout = normHm(b.out); if ((b.in && !tin) || (b.out && !tout)) return { ok: false, error: 'bad-hours' };
      const n = { ...cur }; if (tin) n.in = tin; else delete n.in; if (tout) n.out = tout; else delete n.out;
      await env.RATE.put(k, JSON.stringify(n), { expirationTtl: 3 * 365 * 86400 });
      await audit(env, String(cur.date).slice(0, 7), { at, by, pid, date: cur.date, was: { in: normHm(cur.in), out: normHm(cur.out) }, now: { in: tin, out: tout }, reason });
      ctx.hostFresh = { shift: { [id]: n } };
      return { fixed: { id, in: tin, out: tout, hours: hoursBetween(tin, tout) }, person: await freshMonth(env, me, pid, String(cur.date).slice(0, 7), ctx) };
    }
    if (!(await env.RATE.get('caller:' + phone).catch(() => null))) return { ok: false, error: 'unknown-person' };
    const old = Number(b.in_ts) || 0, remove = b.remove === true; let was = null, s = null, tin = 0, tout = 0;
    if (remove && !old) return { ok: false, error: 'bad-input' };
    /* everything is checked before the stored shift is touched: a refused correction changes nothing */
    if (!remove) { s = { date: String(b.date || ''), from: normHm(b.in), to: normHm(b.out) }; const err = shiftError(s); if (err) return { ok: false, error: err };
      tin = ilEpoch(s.date, s.from); tout = ilEpoch(s.date, s.to); if (tin > ctx.now) return { ok: false, error: 'future' }; }
    ctx.fresh = ctx.fresh || { shift: [], gone: [] };
    if (old) { const ok = `callshiftlog:${ilMonth(old)}:${phone}:${old}`; const hit = await env.RATE.getWithMetadata(ok).catch(() => null);
      if (!hit || hit.value == null) return { ok: false, error: 'unknown-shift' };
      const m = hit.metadata || {}; was = { in: ilHm(Number(m.in) || old), out: m.out ? ilHm(Number(m.out)) : '' };
      await env.RATE.delete(ok); ctx.fresh.gone.push({ phone, in: old }); }
    if (remove) { await audit(env, ilMonth(old), { at, by, pid, date: ilDay(old), was, now: null, reason }); return { fixed: { removed: true }, person: await freshMonth(env, me, pid, ilMonth(old), ctx) }; }
    await logShift(env, phone, tin, tout, 'fix:' + by);
    ctx.fresh.shift.push({ phone, in: tin, out: tout, by: 'fix:' + by });
    await audit(env, ilMonth(tin), { at, by, pid, date: s.date, was, now: { in: s.from, out: s.to }, reason });
    return { fixed: { in: tin, out: tout, hours: hoursOf(tout - tin) }, person: await freshMonth(env, me, pid, ilMonth(tin), ctx) };
  },
  'rate-set': async (env, me, b) => {
    if (!can(me.role, 'pay.rates')) return null;
    const pid = String(b.pid || ''); if (!PID_RE.test(pid)) return { ok: false, error: 'bad-input' };
    const phone = pid.slice(1), p = normPay({ mode: b.mode, rate: b.rate });
    if (!(await env.RATE.get((pid[0] === 'h' ? 'staff:' : 'caller:') + phone).catch(() => null))) return { ok: false, error: 'unknown-person' };
    await env.RATE.put((pid[0] === 'h' ? 'hostpay:' : 'crewpay:') + phone, JSON.stringify(p));
    return { pid, pay: p };
  },
  /* 05/12 the calendar address: a worker gets her own; the leads also get the two team calendars. reset = a new address, the old one stops */
  'cal-link': async (env, me, b) => {
    const lead = can(me.role, 'team.view'), want = String(b.scope || 'me');
    let scope = '';
    if (want === 'rep' || want === 'host') { if (!lead) return null; scope = 'all:' + want; }
    else if (me.pid && PID_RE.test(me.pid) && can(me.role, 'avail.own')) scope = me.pid;
    else return { ok: false, error: 'no-calendar' };
    return { scope: want === 'me' ? 'me' : want, path: '/api/crew-cal/' + (await calToken(env, scope, b.reset === true)) + '.ics' };
  },
  /* 29/12 a month is marked paid (or the mark is taken off), for an agent and for a hostess. Who sees pay may mark; the amount is the server's. */
  'pay-mark': async (env, me, b, ctx) => {
    if (!can(me.role, 'pay.all', { managerSeesPay: ctx.cfg.manager_sees_pay })) return null;
    const pid = String(b.pid || ''), month = String(b.month || '');
    if (!/^[rh]9725\d{8}$/.test(pid) || !MONTH_RE.test(month) || month > ctx.today.slice(0, 7)) return { ok: false, error: 'bad-input' };
    const p = (await people(env)).find(x => x.pid === pid); if (!p) return { ok: false, error: 'not-found' };
    if (p.unpaid) return { ok: false, error: 'not-in-payroll' };
    const k = paidKey(pid, month);
    if (b.on === false) await env.RATE.delete(k);
    else {
      const row = await monthOf(env, p, month, ctx, true);
      if (row.pay.missing_rate) return { ok: false, error: 'no-rate' };
      if (!(row.pay.earned > 0)) return { ok: false, error: 'nothing-to-pay' };
      const date = validDate(b.date) && b.date <= ctx.today ? b.date : ctx.today;
      await env.RATE.put(k, JSON.stringify({ amount: row.pay.earned, date, method: PAY_METHODS.includes(b.method) ? b.method : 'transfer', ref: String(b.ref || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 80), at: new Date(ctx.now).toISOString(), by: String(me.email || me.name || '').slice(0, 80) }), { expirationTtl: 7 * 365 * 86400 });
    }
    const row = await monthOf(env, p, month, ctx, true); row.roles = p.roles;
    /* the record just written is laid over the read (a read right after a write can still be the old one at another edge) */
    const paid = b.on === false ? null : normPaid(await kvJson(env, k)); if (paid) row.paid = paid; row.balance = balanceOf(row.pay.earned, paidSum(p, paid, ctx));
    return { changed: true, person: row, month, name: p.name, paid_on: b.on !== false };
  },
  'cfg-set': async (env, me, b, ctx) => {
    if (!can(me.role, 'settings.owner')) return null;
    const next = normCfg({ ...ctx.cfg, ...(b.cfg && typeof b.cfg === 'object' ? b.cfg : {}) });
    await env.RATE.put('crewcfg', JSON.stringify(next));
    return { cfg: next };
  },
};
export const ROUTE_ACTIONS = Object.keys(ACTIONS);

/* POST /api/crew {action, ...}  ·  a hostess sends {s: <her link id>}; the team sends the session like every admin page */
export async function crewRoute(request, env, origin, d = {}) {
  let b = {}; try { b = await request.json(); } catch { return deny(400, 'bad-json', origin); }
  if (!b || typeof b !== 'object' || Array.isArray(b)) return deny(400, 'bad-json', origin);
  if (!env.RATE) return deny(503, 'kv-not-bound', origin);
  const me = await whoIs(request, env, b);
  if (!me) return deny(403, 'no-access', origin);
  const action = String(b.action || 'read');
  if (!Object.prototype.hasOwnProperty.call(ACTIONS, action)) return deny(400, 'unknown-action', origin);
  if (action !== 'read' && d.overBudget && await d.overBudget(env, 'rl:crew:' + (me.pid || me.email || 'owner'), 240, 3600)) return deny(429, 'slow-down', origin);
  const now = d.now || Date.now(), cfg = normCfg(await kvJson(env, 'crewcfg'));
  const ctx = { now, today: ilDay(now), nowHm: ilHm(now), cfg };
  let out; try { out = await ACTIONS[action](env, me, b, ctx); } catch { return deny(500, 'failed', origin); }
  if (out === null) return deny(403, 'not-allowed', origin);
  if (out.ok === false) return okJson(out, origin);
  const opts = { managerSeesPay: cfg.manager_sees_pay };
  return okJson({ ok: true, me: { role: me.role, role_he: ROLE_HE[me.role], name: me.name, pid: me.pid, screens: SCREENS[me.role], can: permsOf(me.role, opts) }, today: ctx.today, now, ...out }, origin);
}

/* ── the older staff routes (05/12, Richard: money is the owner's; the manager sees pay only while his switch is on) ──
   isAdmin() is true for every signed-in person, so /api/hostess-pay, /api/callers and /api/journal-hostess ask here who it is.
   → null (nobody, or a hostess link) · {me, owner, lead, pay} */
export async function accessOf(request, env, key) {
  const me = await whoIs(request, env, { admin_key: key });
  if (!me || me.role === 'hostess') return null;
  const cfg = normCfg(await kvJson(env, 'crewcfg'));
  return { me, owner: me.role === 'owner', lead: me.role === 'owner' || me.role === 'manager', pay: can(me.role, 'pay.all', { managerSeesPay: cfg.manager_sees_pay }) };
}

/* ── the signed agreement of each worker: one file per person, the owner only ─────────────────────────────────────────
   POST /api/crew-doc · multipart {pid, file} with the key in the x-admin-key header (the sign-in gate swaps a session there)
                      · JSON {admin_key, get: pid} → the file itself · {admin_key, del: pid}
   Never a signed open link: an agreement is a personal document, so every read is an authenticated request. */
const DOC_TYPES = /^(image\/(jpeg|png|webp|heic)|application\/pdf)$/, DOC_MAX = 5 * 1024 * 1024;
export const docMeta = async (env, pid) => { const hit = await env.RATE.getWithMetadata('crewdoc:' + pid, { type: 'stream' }).catch(() => null); try { if (hit && hit.value && hit.value.cancel) await hit.value.cancel(); } catch {} return hit && hit.value != null && hit.metadata ? { name: String(hit.metadata.name || ''), at: String(hit.metadata.at || '') } : null; };
export async function crewDocRoute(request, env, origin) {
  if (!env.RATE) return deny(503, 'kv-not-bound', origin);
  const multi = String(request.headers.get('Content-Type') || '').includes('multipart/form-data');
  let b = {}, form = null;
  if (multi) { try { form = await request.formData(); } catch { return deny(400, 'bad-form', origin); } }
  else { try { b = await request.json(); } catch { return deny(400, 'bad-json', origin); } if (!b || typeof b !== 'object' || Array.isArray(b)) return deny(400, 'bad-json', origin); }
  const me = await whoIs(request, env, { admin_key: multi ? String(request.headers.get('x-admin-key') || '') : b.admin_key });
  if (!me) return deny(403, 'no-access', origin);
  if (!can(me.role, 'pay.rates')) return deny(403, 'not-allowed', origin);
  const pid = String(multi ? form.get('pid') || '' : b.get || b.del || '');
  if (!PID_RE.test(pid)) return okJson({ ok: false, error: 'bad-input' }, origin);
  const k = 'crewdoc:' + pid;
  if (multi) {
    if (!(await env.RATE.get((pid[0] === 'h' ? 'staff:' : 'caller:') + pid.slice(1)).catch(() => null))) return okJson({ ok: false, error: 'unknown-person' }, origin);
    const file = form.get('file'); if (!file || typeof file.arrayBuffer !== 'function') return okJson({ ok: false, error: 'bad-input' }, origin);
    const type = String(file.type || ''); if (!DOC_TYPES.test(type)) return okJson({ ok: false, error: 'bad-type' }, origin);
    const buf = await file.arrayBuffer(); if (!buf.byteLength || buf.byteLength > DOC_MAX) return okJson({ ok: false, error: 'too-big' }, origin);
    const meta = { type, name: String(file.name || '').replace(/[^\w.\u0590-\u05ff -]/g, '').slice(0, 60), at: new Date().toISOString(), by: me.email || me.name };
    await env.RATE.put(k, buf, { metadata: meta });
    return okJson({ ok: true, pid, doc: { name: meta.name, at: meta.at } }, origin);
  }
  if (b.del) { await env.RATE.delete(k); return okJson({ ok: true, pid, doc: null }, origin); }
  const hit = await env.RATE.getWithMetadata(k, { type: 'arrayBuffer' }).catch(() => null);
  if (!hit || !hit.value) return okJson({ ok: false, error: 'no-doc' }, origin);
  const h = new Headers(okJson({}, origin).headers); h.set('Content-Type', (hit.metadata && hit.metadata.type) || 'application/octet-stream'); h.set('Cache-Control', 'private, no-store'); h.set('X-Content-Type-Options', 'nosniff'); h.set('Content-Disposition', 'inline');
  return new Response(hit.value, { headers: h });
}

/* ── §7 a calendar feed per worker (05/12/2026, Richard: "לכל עובדת יהיה את היומן שלה ... לא יוכלו לערוך אותו") ──────
   A subscription address (iCalendar) the phone's calendar reads by itself: read-only by its nature.
     KV crewcal:<token>      the scope: a pid (her own shifts) · 'all:rep' · 'all:host' (the two team calendars of the leads)
     KV crewcaltok:<scope>   the token of that scope (one address per scope; "reset" makes a new one and the old stops working)
   The address is the secret: 32 random hex. A feed holds hours, the event's name and city, and (team calendars only) the
   worker's first name. Never a phone number, never money, never a guest. */
const CAL_RE = /^[0-9a-f]{32}$/;
const icsEsc = v => String(v == null ? '' : v).replace(/[\r\n]+/g, ' ').replace(/([\;,])/g, '\\$1').replace(/\d{7,}/g, '').trim();
const icsUtc = ms => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
const icsDay = date => date.replace(/-/g, '');
export function icsOf({ title = 'ishur', shifts = [], names = null, eventHours = 6, now = Date.now() } = {}) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ishur.io//crew//HE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:' + icsEsc(title), 'X-WR-TIMEZONE:Asia/Jerusalem', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  for (const s of shifts) {
    const who = names ? String(names[s.pid] || '').split(' ')[0] : '';
    const what = s.kind === 'rep' ? 'משמרת מוקד' : (s.name || 'אירוע');
    L.push('BEGIN:VEVENT', 'UID:' + icsEsc(String(s.id).replace(/[^0-9a-z:]/gi, '').replace(/:9725\d{8}$/, m => ':' + m.slice(-4))) + '-' + s.date + '@ishur.io', 'DTSTAMP:' + icsUtc(now));
    const a = minOf(s.from), b = minOf(s.to);
    if (a >= 0) { const st = ilEpoch(s.date, s.from), en = b > a ? ilEpoch(s.date, s.to) : st + (s.kind === 'rep' ? 4 : eventHours) * 3600e3; L.push('DTSTART:' + icsUtc(st), 'DTEND:' + icsUtc(en)); }
    else L.push('DTSTART;VALUE=DATE:' + icsDay(s.date), 'DTEND;VALUE=DATE:' + icsDay(addDays(s.date, 1)));
    L.push('SUMMARY:' + icsEsc((who ? who + ' · ' : '') + what), ...(s.kind !== 'rep' && s.city ? ['LOCATION:' + icsEsc(s.city)] : []), 'TRANSP:OPAQUE', 'END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.join('\r\n') + '\r\n';
}
export async function calToken(env, scope, reset = false) {
  let tok = await env.RATE.get('crewcaltok:' + scope).catch(() => null);
  if (tok && CAL_RE.test(tok) && !reset) return tok;
  if (tok) await env.RATE.delete('crewcal:' + tok).catch(() => {});
  tok = [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join('');
  await env.RATE.put('crewcal:' + tok, scope); await env.RATE.put('crewcaltok:' + scope, tok);
  return tok;
}
/* GET /api/crew-cal/<token>.ics — no session: the address itself is the key */
export async function crewCalRoute(request, env, d = {}) {
  const m = /\/api\/crew-cal\/([0-9a-f]{32})\.ics$/.exec(new URL(request.url).pathname);
  const no = () => new Response('not found', { status: 404, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
  if (!m || !env.RATE) return no();
  const scope = await env.RATE.get('crewcal:' + m[1]).catch(() => null); if (!scope) return no();
  const now = d.now || Date.now(), today = ilDay(now), from = addDays(today, -14), to = addDays(today, 120), cfg = normCfg(await kvJson(env, 'crewcfg'));
  let shifts = [], names = null, title = 'ishur · המשמרות שלי';
  if (scope === 'all:rep' || scope === 'all:host') { names = {}; for (const p of await people(env)) names[p.pid] = p.name;
    shifts = scope === 'all:rep' ? await repPlanned(env, from, to) : await hostessShifts(env, from, to); title = scope === 'all:rep' ? 'ishur · מוקדניות' : 'ishur · דיילות'; }
  else if (PID_RE.test(scope)) shifts = (scope[0] === 'r' ? await repPlanned(env, from, to) : await hostessShifts(env, from, to)).filter(s => s.pid === scope);
  else return no();
  return new Response(icsOf({ title, shifts: sortShifts(shifts), names, eventHours: cfg.event_hours, now }), { status: 200, headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, max-age=900', 'X-Robots-Tag': 'noindex, nofollow', 'Content-Disposition': 'inline; filename="ishur.ics"' } });
}
