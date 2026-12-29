/* ============================================================================
   ishur.io · recruit.js · גיוס דיילות (Richard 27/12/2026)
   ----------------------------------------------------------------------------
   A public "leave your details" form (ishur.io/jobs) for hostesses, and the workers area that reads it.
   Nothing here sends a message to anybody. A new applicant is one Slack line to the team.

   KV: hcand:<phone>            = {phone, name, roles[] ('hostess' | 'rep'; none = hostess), city, areas[], days[], off[] (dates she cannot), exp, car, note, status, team_note, flag?,
                                   at, updated_at, src, ratings: [{id, at, by, event, date, stars, note}]}
       hcandip:<ip>:<UTC hour>  = count
   Status: new (השאירה פרטים) · active (פעילה) · irrelevant (לא רלוונטית) · fired (פוטרה)
   A well-formed applicant is ALWAYS stored: people on one mobile carrier share an address, and a browser can
   fill the hidden field by itself. Such a record gets flag 'hp' / 'flood' and no Slack line; it never overwrites
   an existing record. Only past 60 an hour from one address is a submission dropped.
   The existing hostesses (staff:<phone>, added in the hostess screen) are listed here too, as active.
   Events = her shifts (hostshift:<tok8>:<phone>, written by the assignment route): past = worked, the rest = coming.
   ========================================================================== */
import { normPhone, isIlMobile, kvPrefix } from './lib.js';

/* 29/12 (Richard: "סטטוסים כמו לידים, שנדע עם מי דיברנו ומי מתאימה, ולהפריד מהדיילות שכבר גויסו"): the steps of an applicant
   (new → called → talked → fit), then active = recruited, she moves to the team list. irrelevant / fired close a record. */
export const STATUSES = ['new', 'called', 'talked', 'fit', 'active', 'irrelevant', 'fired'];
export const STATUS_HE = { new: 'השאירה פרטים', called: 'חויג, לא ענתה', talked: 'דיברנו', fit: 'מתאימה', active: 'גויסה', irrelevant: 'לא רלוונטית', fired: 'פוטרה' };
export const AREAS = ['צפון', 'חיפה והקריות', 'שרון', 'מרכז', 'שפלה', 'ירושלים והסביבה', 'דרום', 'אילת'];   /* north to south */
export const DAYS = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'מוצ״ש'];
/* 29/12 (Richard: "תהליך אחד מסודר לגיוס דיילת או מוקדנית"): what she applies for. A record with no roles is a hostess
   (every record before 29/12). hostess → staff:<phone> · rep (מוקדנית) → caller:<phone> · both → both. */
export const JOBS = ['hostess', 'rep'];
export const JOB_HE = { hostess: 'דיילת', rep: 'מוקדנית' };
export const cleanJobs = v => { const out = JOBS.filter(x => (Array.isArray(v) ? v : []).map(String).includes(x)); return out.length ? out : ['hostess']; };
const ilDay = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(ms));
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const pick = (list, allowed) => [...new Set((Array.isArray(list) ? list : []).map(x => String(x)).filter(x => allowed.includes(x)))];
const pj = s => { try { return JSON.parse(s); } catch { return null; } };
export const maskPhone = p => { const d = String(p || '').replace(/\D/g, ''); const l = d.startsWith('972') ? '0' + d.slice(3) : d; return l.length >= 7 ? l.slice(0, 3) + '•••••' + l.slice(-2) : l; };

/* the form → a clean record, or {error}. Pure. */
/* 27/12 the dates she marked "cannot": real dates, Sunday to Thursday, at most 70 days ahead (the form shows up to the end of next month) of `today` */
export function cleanOff(list, today) {
  const max = new Date(Date.parse(today + 'T00:00:00Z') + 70 * 86400e3).toISOString().slice(0, 10);
  return [...new Set((Array.isArray(list) ? list : []).map(String).filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x) && x >= today && x <= max && ![5, 6].includes(new Date(x + 'T00:00:00Z').getUTCDay())))].sort().slice(0, 40);
}
/* 29/12 night: an agent's daily availability from the form: {dow: [shift ids]} for Sunday (0) to Friday (5; Friday has the morning only) */
const SH = ['m', 'n', 'e'];
export function cleanRepDays(v) {
  const out = {}; if (!v || typeof v !== 'object') return out;
  for (let d = 0; d <= 5; d++) { const ids = SH.filter(id => (Array.isArray(v[d]) ? v[d].map(String) : []).includes(id) && (d < 5 || id === 'm')); if (ids.length) out[d] = ids; }
  return out;
}
/* both roles: a date she cannot, and which part of it: 'm' the morning (calls), 'e' the evening (events), 'all' */
export function cleanOffParts(v, today) {
  const out = {}; if (!v || typeof v !== 'object') return out;
  for (const date of cleanOff(Object.keys(v), today)) if (['m', 'e', 'all'].includes(v[date])) out[date] = v[date];
  return out;
}
export function parseApply(b = {}) {
  const name = clean(b.name, 60), phone = normPhone(b.phone);
  if (name.length < 2) return { error: 'name' };
  if (!isIlMobile(phone)) return { error: 'phone' };
  return { phone, name, roles: cleanJobs(b.roles), city: clean(b.city, 40), areas: pick(b.areas, AREAS), days: pick(b.days, DAYS),
    exp: clean(b.exp, 300), car: b.car === true || b.car === 'yes', car_asked: b.car === true || b.car === false || b.car === 'yes' || b.car === 'no', note: clean(b.note, 500) };
}
export const avgStars = r => { const xs = (r || []).map(x => Number(x.stars)).filter(n => n >= 1 && n <= 5); return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length * 10) / 10 : null; };

/* PUBLIC: POST /api/hostess-apply. Always answers ok to a well-formed body, so the page never shows an error wording. */
export async function handleApply(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!env.RATE) return d.okJson({ ok: true }, origin);
  const now = d.now ? d.now() : Date.now();
  /* the form asks once for the hours of the three shifts (the owner's settings); nothing is stored */
  if (b.ask === 'shifts') return d.okJson({ ok: true, shifts: d.repShifts ? await d.repShifts(env).catch(() => null) : null }, origin);
  const p = parseApply(b);
  if (p.error) return d.okJson({ ok: false, field: p.error }, origin);
  const ip = request.headers.get('cf-connecting-ip') || 'x', hk = `hcandip:${ip}:${new Date(now).toISOString().slice(0, 13)}`;
  const seen = Number(await env.RATE.get(hk).catch(() => 0)) || 0;
  if (seen >= 60) return d.okJson({ ok: true }, origin);
  await env.RATE.put(hk, String(seen + 1), { expirationTtl: 7200 }).catch(() => {});
  if (b.off != null) p.off = cleanOff(b.off, ilDay(now));
  /* 29/12 night: the availability step follows the role. An agent: shifts per weekday. Both: also, per date, which part she cannot */
  if (p.roles.includes('rep') && b.rep_days != null) p.rep_days = cleanRepDays(b.rep_days);
  if (p.roles.length > 1 && b.off_parts != null) { p.off_parts = cleanOffParts(b.off_parts, ilDay(now)); p.off = Object.keys(p.off_parts).filter(x => p.off_parts[x] !== 'm'); }
  if (!p.roles.includes('hostess')) p.off = [];
  const flag = clean(b.website, 50) ? 'hp' : seen >= 6 ? 'flood' : '';
  const old = pj(await env.RATE.get('hcand:' + p.phone).catch(() => null) || 'null');
  if (old && flag) return d.okJson({ ok: true }, origin);   /* a doubtful submission never overwrites a record */
  const at = new Date(now).toISOString();
  const rec = { ...(old || {}), ...p, status: (old && old.status) || 'new', team_note: (old && old.team_note) || '', ratings: (old && old.ratings) || [],
    at: (old && old.at) || at, updated_at: at, src: clean(b.src, 40) || (old && old.src) || '', form: true };
  if (flag) rec.flag = flag; else delete rec.flag;
  /* she applied again for another role: the answers of a role she no longer asks for do not stay */
  if (!rec.roles.includes('rep')) delete rec.rep_days;
  if (rec.roles.length < 2) delete rec.off_parts;
  await env.RATE.put('hcand:' + p.phone, JSON.stringify(rec));
  if (!old && !flag && d.slackPost) await d.slackPost(env, `🙋‍♀️ *${rec.roles.length > 1 ? 'מועמדת חדשה (דיילת ומוקדנית)' : rec.roles[0] === 'rep' ? 'מוקדנית חדשה' : 'דיילת חדשה'} השאירה פרטים:* ${rec.name}${rec.city ? ' · ' + rec.city : ''}${rec.areas.length ? ' · ' + rec.areas.join(', ') : ''} · <https://ishur.io/next/recruits.html|לרשימה>`, { oneoff: true }).catch(() => {});
  return d.okJson({ ok: true }, origin);
}

/* 29/12 (Richard: "נשלח לקבוצת הוואטסאפ קישור שכל אחת תמלא זמינות שלה בכל שבוע, ולפי זה נתאם"): PUBLIC POST /api/hostess-week
   {phone, lookup:true, days[]} → {me:{name (first), roles[]}, rep:{slots, days}} for a number on a list; {ok:true} for any other.
   {phone, week (the Sunday), days[] (the days the page showed), can[] (the days she can work), rep:{date:[m|n|e]}} → {ok:true}.
   A hostess on the list
   (staff:<phone>, role hostess) is recorded; the days she did not mark go to hostunavail:<phone> (the list the assignment
   screen reads) and the days she marked come off it. hostweek:<phone> = {week, at, can[], off[]} is what the team sees.
   Only days from today to 13 days ahead are taken. Nothing is sent to anybody. */
export async function handleWeek(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!env.RATE) return d.okJson({ ok: true }, origin);
  const now = d.now ? d.now() : Date.now(), today = ilDay(now), max = ilDay(now + 13 * 86400e3);
  const phone = normPhone(b.phone); if (!isIlMobile(phone)) return d.okJson({ ok: false, field: 'phone' }, origin);
  /* one person = two requests (who am I, then her answer), and a whole group can sit on one carrier address */
  const ip = request.headers.get('cf-connecting-ip') || 'x', hk = `hweekip:${ip}:${new Date(now).toISOString().slice(0, 13)}`;
  const seen = Number(await env.RATE.get(hk).catch(() => 0)) || 0;
  if (seen >= 80) return d.okJson({ ok: true }, origin);
  await env.RATE.put(hk, String(seen + 1), { expirationTtl: 7200 }).catch(() => {});
  const st0 = pj(await env.RATE.get('staff:' + phone).catch(() => null) || 'null'), st = st0 && st0.role === 'hostess' ? st0 : null;
  const cl = d.repWeek ? await callerOf(env, phone) : null;
  /* a number that is on no list gets the same plain answer as everybody: the page shows its thanks screen */
  if (!st && !cl) return d.okJson({ ok: true }, origin);
  const okDay = x => /^\d{4}-\d{2}-\d{2}$/.test(x) && x >= today && x <= max;
  const days = [...new Set((Array.isArray(b.days) ? b.days : []).map(String).filter(okDay))].sort().slice(0, 14);
  if (b.lookup === true) {   /* who am I: her first name, her role(s) and, for an agent, the shifts of each day. Nothing is written. */
    const out = { ok: true, me: { name: String((st || cl).name || '').trim().split(/\s+/)[0].slice(0, 30), roles: [...(st ? ['hostess'] : []), ...(cl ? ['rep'] : [])] } };
    if (cl && d.repGrid) out.rep = await d.repGrid(env, days, now);
    return d.okJson(out, origin);
  }
  let wrote = false;
  if (st && days.length) {
    const can = [...new Set((Array.isArray(b.can) ? b.can : []).map(String).filter(x => days.includes(x)))].sort();
    const off = days.filter(x => !can.includes(x));
    const uk = 'hostunavail:' + phone, cur = pj(await env.RATE.get(uk).catch(() => null) || 'null') || [];
    const next = [...new Set([...cur.filter(x => !days.includes(x)), ...off])].sort().slice(-200);
    if (next.length) await env.RATE.put(uk, JSON.stringify(next), { expirationTtl: 500 * 86400 }); else await env.RATE.delete(uk);
    await env.RATE.put('hostweek:' + phone, JSON.stringify({ week: /^\d{4}-\d{2}-\d{2}$/.test(String(b.week || '')) ? b.week : days[0], at: new Date(now).toISOString(), can, off }), { expirationTtl: 60 * 86400 });
    wrote = true;
  }
  /* an agent: the shifts she tapped per day (crew.js saveRepWeek writes them where the planner reads) */
  if (cl && b.rep && typeof b.rep === 'object' && !Array.isArray(b.rep)) { const picks = {}; for (const k of Object.keys(b.rep).filter(okDay).slice(0, 14)) picks[k] = b.rep[k]; await d.repWeek(env, phone, picks, { now, week: String(b.week || '') }); }
  if (wrote && d.dirty) await d.dirty(env).catch(() => {});
  return d.okJson({ ok: true }, origin);
}

/* her shifts, read through the index key (KV list() lags its own writes): {phone: [{tok8, date, name}]} newest first */
async function shiftsOf(env, phones) {
  const want = new Set(phones), out = {};
  const ids = (pj(await env.RATE.get('hostshiftidx').catch(() => null) || 'null') || []).filter(id => /^[0-9a-f]{8}:9725\d{8}$/.test(String(id)) && want.has(String(id).slice(9)));
  await Promise.all(ids.map(async id => { const s = pj(await env.RATE.get('hostshift:' + id).catch(() => null) || 'null'); if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(String(s.date || ''))) return;
    const ph = id.slice(9); (out[ph] = out[ph] || []).push({ tok8: id.slice(0, 8), date: s.date, name: String(s.name || '').slice(0, 80) }); }));
  for (const k of Object.keys(out)) out[k].sort((a, c) => c.date.localeCompare(a.date));
  return out;
}
const view = (r, sh, today, staff, wk, caller, rw) => { const mine = sh[r.phone] || [];
  /* her roles: what she applied for; once she is on a list (staff: / caller:), that list counts too */
  const roles = JOBS.filter(x => (Array.isArray(r.roles) ? r.roles.includes(x) : x === 'hostess' && !r.rep_only) || (x === 'hostess' ? !!staff : !!caller));
  return { phone: r.phone, name: r.name, roles: roles.length ? roles : ['hostess'], caller: !!caller, city: r.city || '', areas: r.areas || [], days: r.days || [], off: (r.off || []).filter(x => x >= today), exp: r.exp || '', car: r.car === true ? true : r.car_asked ? false : null,   /* null = the form did not ask yet (before 27/12) */ note: r.note || '',
    status: STATUSES.includes(r.status) ? r.status : 'new', team_note: r.team_note || '', at: r.at || '', updated_at: r.updated_at || '', src: r.src || '', flag: r.flag || '',
    staff: !!staff, form: !!r.form, events: mine.filter(x => x.date < today).length, coming: mine.filter(x => x.date >= today).length, shifts: mine.slice(0, 40),
    ratings: r.ratings || [], stars: avgStars(r.ratings), calls: (r.contacts || []).length, last_call: ((r.contacts || [])[0] || {}).at || '',
    week: wk && wk.at ? { at: wk.at, week: wk.week || '', can: (wk.can || []).filter(x => x >= today), off: (wk.off || []).filter(x => x >= today) } : null,   /* 29/12 her answer to the weekly availability link */
    rep_days: r.rep_days || null, off_parts: r.off_parts || null,
    rep_only: !!r.rep_only,   /* added in the call-centre screen, never filled the form: no recruiting status to change */
    rep_week: rw && rw.at ? { at: rw.at, shifts: Object.keys(rw.can || {}).filter(x => x >= today).reduce((n, x) => n + (rw.can[x] || []).length, 0) } : null,   /* an agent's answer: how many shifts she can */
    to_rate: mine.filter(x => x.date < today && !(r.ratings || []).some(q => q.tok8 === x.tok8)).slice(0, 3) }; };
/* 27/12 (Richard: "active = she is in the hostess list, no retyping"): becoming active writes the SAME record the hostess
   screen writes (staff:<phone> + staffsid:<sid>), with her areas, car and experience on it, and adds the dates she marked
   to hostunavail:<phone> (the list the assignment screen reads). Nothing is sent to her here: the report link goes out
   from the hostess screen, or with the monthly link. A hostess who is already there keeps her record; only details are added. */
const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n / 2)), x => x.toString(16).padStart(2, '0')).join('');
export async function enroll(env, rec, now) {
  const k = 'staff:' + rec.phone, prev = pj(await env.RATE.get(k).catch(() => null) || 'null');
  if (prev && prev.role && prev.role !== 'hostess') return prev;   /* the number belongs to somebody of the team: left alone */
  const st = { ...(prev || {}), name: (prev && prev.name) || rec.name, role: 'hostess', g: (prev && prev.g) || 'f', sid: (prev && prev.sid) || hex(12), at: (prev && prev.at) || new Date(now).toISOString(),
    areas: rec.areas || [], car: !!rec.car, exp: rec.exp || '', from: (prev && prev.from) || (prev ? '' : 'recruit') };
  await env.RATE.put(k, JSON.stringify(st)); await env.RATE.put('staffsid:' + st.sid, rec.phone);
  const off = (rec.off || []).filter(x => x >= ilDay(now));
  if (off.length) { const uk = 'hostunavail:' + rec.phone, cur = pj(await env.RATE.get(uk).catch(() => null) || 'null') || []; await env.RATE.put(uk, JSON.stringify([...new Set([...cur, ...off])].sort().slice(-200)), { expirationTtl: 500 * 86400 }); }
  return st;
}
/* 29/12 an agent who was recruited: the SAME record the call-centre screen writes (caller:<phone>), with her name and active.
   No email yet, so she has no sign-in until the owner sets one there. An existing record is never touched (an email or an
   "inactive" the owner set stays). Nothing is sent to her. */
const UNDO_MS = 10 * 60000;   /* how long "ביטול" may take back what "סימון כגויסה" wrote */
export async function enrollRep(env, rec, now) {
  const k = 'caller:' + rec.phone, prev = pj(await env.RATE.get(k).catch(() => null) || 'null');
  if (prev) return prev;
  const c = { name: String(rec.name || '').slice(0, 40), email: '', active: true, at: new Date(now).toISOString(), from: 'recruit' };
  await env.RATE.put(k, JSON.stringify(c));
  return c;
}
async function callerOf(env, ph) { const c = pj(await env.RATE.get('caller:' + ph).catch(() => null) || 'null'); return c && c.name && c.active !== false ? c : null; }
/* an agent who was added in the call-centre screen and never filled the form */
const fromCaller = (phone, c) => ({ phone, name: String(c.name || '').slice(0, 60), status: 'active', at: c.at || '', ratings: [], roles: ['rep'], rep_only: true });
/* a hostess who was added in the hostess screen and never filled the form */
const fromStaff = (phone, st) => ({ phone, name: String(st.name || '').slice(0, 60), status: 'active', at: st.at || '', ratings: [] });

/* MANAGER: POST /api/hostess-cands {action: list | set | touch | untouch | rate | unrate} */
export async function handleCands(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!d.isAdmin(env, b.admin_key || request.headers.get('x-admin-key') || '')) return d.deny(403, 'bad-admin-key', origin);
  if (!env.RATE) return d.deny(503, 'kv-not-bound', origin);
  const who = String(request.headers.get('x-ishur-user') || '').trim().toLowerCase();
  let lead = true;   /* the admin key with no signed-in user = the owner */
  if (who && d.rolesOf) { const roles = await d.rolesOf(env, who).catch(() => []); if (!roles.some(r => r === 'admin' || r === 'dev' || r === 'owner')) return d.okJson({ ok: false, error: 'admin-only', he: 'האזור הזה פתוח למנהלים בלבד.' }, origin);
    lead = roles.some(r => r === 'admin' || r === 'owner'); }
  const now = d.now ? d.now() : Date.now(), action = String(b.action || 'list');
  const today = ilDay(now);
  const staffOf = async ph => { const st = pj(await env.RATE.get('staff:' + ph).catch(() => null) || 'null'); return st && st.role === 'hostess' ? st : null; };
  if (action === 'list') {
    const [all, staffAll, callAll] = await Promise.all([kvPrefix(env, 'hcand:'), kvPrefix(env, 'staff:').catch(() => ({})), kvPrefix(env, 'caller:').catch(() => ({}))]);
    const callers = {}; for (const [ph, v] of Object.entries(callAll)) { const c = pj(v); if (c && c.name && c.active !== false && isIlMobile(ph)) callers[ph] = c; }
    const staff = {}; for (const [ph, v] of Object.entries(staffAll)) { const st = pj(v); if (st && st.role === 'hostess' && isIlMobile(ph)) staff[ph] = st; }   /* kvPrefix returns the keys without the prefix */
    const recs = Object.values(all).map(v => pj(v)).filter(r => r && isIlMobile(r.phone)).map(r => ({ ...r, form: r.form !== false }));
    const have = new Set(recs.map(r => r.phone));
    for (const [ph, st] of Object.entries(staff)) if (!have.has(ph)) { recs.push(fromStaff(ph, st)); have.add(ph); }
    for (const [ph, c] of Object.entries(callers)) if (!have.has(ph)) recs.push(fromCaller(ph, c));
    const sh = await shiftsOf(env, recs.map(r => r.phone));
    const wk = {}; await Promise.all(Object.keys(staff).slice(0, 300).map(async ph => { const w = pj(await env.RATE.get('hostweek:' + ph).catch(() => null) || 'null'); if (w) wk[ph] = w; }));   /* read by key: list() lags */
    const rwk = {}; await Promise.all(Object.keys(callers).slice(0, 300).map(async ph => { const w = pj(await env.RATE.get('repweek:' + ph).catch(() => null) || 'null'); if (w) rwk[ph] = w; }));
    const rows = recs.map(r => view(r, sh, today, staff[r.phone], wk[r.phone], callers[r.phone], rwk[r.phone])).sort((a, c) => String(c.at).localeCompare(String(a.at)));
    const counts = {}; for (const s of STATUSES) counts[s] = rows.filter(r => r.status === s).length;
    return d.okJson({ ok: true, rows, counts, statuses: STATUS_HE, areas: AREAS, days: DAYS, jobs: JOB_HE }, origin);
  }
  const phone = normPhone(b.phone); if (!isIlMobile(phone)) return d.okJson({ ok: false, error: 'not-found' }, origin);
  const st = await staffOf(phone), stored = pj(await env.RATE.get('hcand:' + phone).catch(() => null) || 'null');
  const cl = await callerOf(env, phone);
  const rec = stored ? { ...stored, form: stored.form !== false } : st ? { ...fromStaff(phone, st), form: false } : cl ? { ...fromCaller(phone, cl), form: false } : null;
  if (!rec) return d.okJson({ ok: false, error: 'not-found' }, origin);
  const was = { status: rec.status || 'new', jobs: Array.isArray(rec.roles) ? rec.roles.join() : '' };
  if (action === 'set') {
    if (b.status != null) { if (!STATUSES.includes(b.status)) return d.okJson({ ok: false, error: 'bad-status' }, origin); rec.status = b.status; }
    if (b.roles != null) { rec.roles = cleanJobs(b.roles); delete rec.rep_only; }
    if (b.team_note != null) rec.team_note = clean(b.team_note, 500);
    if (b.areas != null) rec.areas = pick(b.areas, AREAS);
    if (b.days != null) rec.days = pick(b.days, DAYS);
    if (b.name != null && clean(b.name, 60).length >= 2) rec.name = clean(b.name, 60);
    if (b.city != null) rec.city = clean(b.city, 40);
    if (b.flag === '') delete rec.flag;
  } else if (action === 'touch') {
    /* one tap after a call: when and who. The first call moves a new applicant to "called"; a later status is never moved back. */
    rec.contacts = [{ at: new Date(now).toISOString(), by: who, kind: 'call' }, ...(rec.contacts || [])].slice(0, 50);
    if ((rec.status || 'new') === 'new') rec.status = 'called';
  } else if (action === 'untouch') {
    rec.contacts = (rec.contacts || []).slice(1);
  } else if (action === 'rate') {
    const stars = Math.floor(Number(b.stars)); if (!(stars >= 1 && stars <= 5)) return d.okJson({ ok: false, error: 'bad-stars' }, origin);
    rec.ratings = [{ id: 'r' + now.toString(36), at: new Date(now).toISOString(), by: who, tok8: /^[0-9a-f]{8}$/.test(String(b.tok8 || '')) ? b.tok8 : '', event: clean(b.event, 80), date: /^\d{4}-\d{2}-\d{2}$/.test(String(b.date || '')) ? b.date : '', stars, note: clean(b.note, 300) }, ...(rec.ratings || [])].slice(0, 200);
  } else if (action === 'unrate') {
    rec.ratings = (rec.ratings || []).filter(x => x.id !== String(b.id || ''));
  } else return d.deny(400, 'unknown-action', origin);
  /* 29/12 "גויסה" puts her on the list of each role she holds. A hostess: as before (her details are refreshed on every save
     while she is active). An agent: only at the moment she becomes active or gets the role, so a later note never brings back
     a caller the owner removed. A record with no hostess role never writes staff:. */
  const jobs = Array.isArray(rec.roles) ? cleanJobs(rec.roles) : rec.rep_only ? ['rep'] : ['hostess'];
  const active = rec.status === 'active' && action === 'set';
  /* a caller record is the phone the recorded dial rings: as in callers.js, only the owner or a manager adds one */
  if (active && jobs.includes('rep') && !cl && !lead) return d.okJson({ ok: false, error: 'admin-only', he: 'מוקדנית מגייסים רק בעלים או מנהלת.' }, origin);
  rec.updated_at = new Date(now).toISOString();
  await env.RATE.put('hcand:' + phone, JSON.stringify(rec));
  let st2 = active && jobs.includes('hostess') ? await enroll(env, rec, now) : st;
  let cl2 = active && jobs.includes('rep') && (was.status !== 'active' || was.jobs !== jobs.join()) ? await enrollRep(env, rec, now) : cl;
  /* 29/12 night: what she answered in the form about shifts becomes her weekly pattern, so the planner starts with it (never over an existing one) */
  if (cl2 && cl2 !== cl && rec.rep_days && d.repDefaults) await d.repDefaults(env, phone, rec.rep_days, rec.off_parts || {}, { now }).catch(() => null);
  /* 29/12 "ביטול" right after "סימון כגויסה": the tap is taken back whole, so she leaves the lists it put her on. Only a record
     that recruiting itself made in the last minutes goes: one that was there before (older, or made in another screen, or a
     caller who already has a sign-in) stays. A plain move back to candidates (no undo) never removes anybody. */
  if (action === 'set' && b.undo === true && was.status === 'active' && rec.status !== 'active') {
    const fresh = x => !!x && x.from === 'recruit' && now - new Date(x.at || 0).getTime() < UNDO_MS;
    if (fresh(st) && st.role === 'hostess') { await env.RATE.delete('staff:' + phone); if (st.sid) await env.RATE.delete('staffsid:' + st.sid); st2 = null; }
    if (fresh(cl) && !cl.email && lead) { await env.RATE.delete('caller:' + phone); await env.RATE.delete('crewavail:r' + phone); cl2 = null; }   /* with the weekly pattern the same tap wrote from her form */
  }
  return d.okJson({ ok: true, changed: true, row: view(rec, await shiftsOf(env, [phone]), today, st2 && st2.role === 'hostess' ? st2 : null, pj(await env.RATE.get('hostweek:' + phone).catch(() => null) || 'null'), cl2 && cl2.active !== false ? cl2 : null, pj(await env.RATE.get('repweek:' + phone).catch(() => null) || 'null')) }, origin);
}
