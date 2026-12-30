/* ============================================================================
   ishur.io · alcohol.js · ניהול אלכוהול באירוע (29/12/2026, Richard)
   ----------------------------------------------------------------------------
   A paid add-on: the couple brings the alcohol to the hall, ONE hostess of ours is responsible only for it until 00:00.
   She counts the bottles against the couple's list, hands them to the bar in stages, records every hand-out, counts what
   is left sealed at the end and gives it back. The couple sees: brought / opened / returned sealed, per drink.
   Price (paylink.js ALCOHOL_PRICE): ₪590, only on an order / event that has our hostesses (no price without them).

   Off switch: ALCOHOL_ADDON (wrangler.toml; missing = off). Off = nothing is offered and no payment link is made.
   An event that already paid keeps its list, its hostess and its bar sheet (the money was taken).
   Nothing here sends a message to a client, a guest or a lead.

   KV: alcohol:<tok8>   = {token, who:{name, phone}, at, sum, ref, src:'board'|'package'}      the purchase
       alcoholidx        = [tok8, …]            (KV list() lags its own writes: the events are found by this one key)
       alcassign:<tok8> = {phone, date, time, name, city, at, by}                              the one alcohol hostess
       alclist:<tok8>   = {items:[{id, name, size, count}], at}                                the couple's list
       alcsheet:<tok8>  = {extra:[{id, name, size}], open:{id:n}, close:{id:n}, outs:{opId:{item, n, at}}, note, seen:[opId], locked:{at, by}}
   §1 pure (test/alcohol.test.mjs) · §2 I/O
   ============================================================================ */
import { alcoholPrice, ALCOHOL_LABEL, ALCOHOL_PRICE } from './paylink.js';

export const alcoholOn = env => String((env && env.ALCOHOL_ADDON) || '').toLowerCase() === 'on';
export const ROLE_HE = 'אלכוהול';
export const OFFER_MIN_DAYS = 3;          /* offered only for an event more than 3 days ahead */
export const MAX_ITEMS = 60, MAX_COUNT = 999, MAX_OUT = 99;
const TTL = 400 * 86400;
const TOK8 = /^[0-9a-f]{8}$/, TOKEN = /^[0-9a-f-]{36}$/, PHONE = /^9725\d{8}$/, DAY = /^\d{4}-\d{2}-\d{2}$/, HM = /^([01]?\d|2[0-3]):([0-5]\d)$/, SID = /^[0-9a-f]{24}$/, OPID = /^[a-z0-9]{6,24}$/;
const S = v => String(v == null ? '' : v);
const pj = v => { try { return JSON.parse(v); } catch { return null; } };
const int = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v)) || 0));

/* ── §1 pure ─────────────────────────────────────────────────────────────── */
/* Israel wall clock of a moment: "YYYY-MM-DD HH:MM" (sorts as text) */
export function ilStamp(ms = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}
export const dayPlus = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400e3).toISOString().slice(0, 10);
export const daysTo = (day, now = Date.now()) => Math.round((Date.parse(day + 'T00:00:00Z') - Date.parse(ilStamp(now).slice(0, 10) + 'T00:00:00Z')) / 86400e3);
export const normHm = v => { const m = HM.exec(S(v).trim()); return m ? m[1].padStart(2, '0') + ':' + m[2] : ''; };

/* the add-on is offered only for a dated event more than 3 days ahead, not cancelled */
export function offerable(ev, now = Date.now()) {
  return !!ev && DAY.test(S(ev.date)) && !ev.cancelled && daysTo(ev.date, now) > OFFER_MIN_DAYS;
}
/* the couple edits the list until the event starts (no start time on the event: until 16:00 on its day) */
export function listEditable(ev, now = Date.now()) {
  if (!ev || !DAY.test(S(ev.date))) return true;
  return ilStamp(now) < `${ev.date} ${normHm(ev.time) || '16:00'}`;
}
/* the hostess's shift by default: one hour before the event start until 00:00. No start time = no default (the hours are typed). */
export function shiftDefault(time) {
  const t = normHm(time); if (!t) return { def_in: '', def_out: '' };
  const min = (Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) + 1380) % 1440;
  return { def_in: String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0'), def_out: '00:00' };
}
/* the bar sheet opens on the event day and stays open until noon of the next day: the closing count and the hand-over are after midnight */
export function barWindow(day, now = Date.now()) {
  if (!DAY.test(S(day))) return 'before';
  const st = ilStamp(now);
  if (st < day + ' 00:00') return 'before';
  return st < dayPlus(day, 1) + ' 12:00' ? 'open' : 'after';
}
/* the couple sees the summary from 08:00 on the morning after the event, once the hostess closed the sheet */
export function summaryVisible(day, sheet, now = Date.now()) {
  return !!(sheet && sheet.locked && sheet.locked.at) && DAY.test(S(day)) && ilStamp(now) >= dayPlus(day, 1) + ' 08:00';
}
const clean = (v, n) => S(v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const itemId = v => { const s = S(v).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16); return s.length >= 4 ? s : ''; };
/* what the couple typed → at most 60 rows {id, name, size, count}; rows with no name are dropped, ids are kept or made */
export function normList(items) {
  const out = [], seen = new Set();
  for (const x of (Array.isArray(items) ? items : []).slice(0, 200)) {
    const name = clean(x && x.name, 40); if (!name) continue;
    let id = itemId(x && x.id); if (!id || seen.has(id)) { let i = out.length; do { id = 'd' + (i++).toString(36).padStart(4, '0'); } while (seen.has(id)); }
    seen.add(id); out.push({ id, name, size: clean(x && x.size, 14), count: int(x && x.count, 0, MAX_COUNT) });
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
}
export const emptySheet = () => ({ extra: [], open: {}, close: {}, outs: {}, note: '', seen: [], locked: null });
/* the drinks of the night: the couple's list, then what the hostess added at the hall */
export function sheetItems(list, sheet) {
  const base = ((list && list.items) || []).map(x => ({ id: x.id, name: x.name, size: x.size || '', listed: Number(x.count) || 0 }));
  const have = new Set(base.map(x => x.id));
  for (const x of (sheet && sheet.extra) || []) if (!have.has(x.id)) { have.add(x.id); base.push({ id: x.id, name: x.name, size: x.size || '', listed: 0, added: true }); }
  return base;
}
/* The phone keeps every tap and sends it when there is a connection, maybe more than once: each operation has its own id
   and is applied once. Counts are absolute. After "סיום ומסירה" nothing changes.
   ops: {id, t:'open'|'close', item, n} · {id, t:'out', item, n, at} · {id, t:'undo', ref} · {id, t:'note', text} · {id, t:'item', item, name, size} · {id, t:'lock'}
   → {sheet, done:[id], refused:[id], changed} */
export function applyOps(sheet, ops, { items = [], now = Date.now(), by = '' } = {}) {
  const sh = { ...emptySheet(), ...(sheet || {}) };
  sh.extra = (sh.extra || []).slice(); sh.open = { ...(sh.open || {}) }; sh.close = { ...(sh.close || {}) }; sh.outs = { ...(sh.outs || {}) }; sh.seen = (sh.seen || []).slice();
  const known = new Set([...items.map(x => x.id), ...sh.extra.map(x => x.id)]), seen = new Set(sh.seen), done = [], refused = [];
  let changed = false;
  for (const op of (Array.isArray(ops) ? ops : []).slice(0, 120)) {
    const id = S(op && op.id); if (!OPID.test(id)) continue;
    if (seen.has(id)) { done.push(id); continue; }
    if (sh.locked) { refused.push(id); continue; }
    const t = S(op.t), item = S(op.item);
    let ok = false;
    if (t === 'open' || t === 'close') { if (known.has(item)) { sh[t][item] = int(op.n, 0, MAX_COUNT); ok = true; } }
    else if (t === 'out') { const n = int(op.n, 0, MAX_OUT); if (known.has(item) && n > 0) { sh.outs[id] = { item, n, at: Number(op.at) > 0 ? Math.min(Number(op.at), now) : now }; ok = true; } }
    else if (t === 'undo') { const ref = S(op.ref); if (OPID.test(ref)) { delete sh.outs[ref]; if (!seen.has(ref)) { seen.add(ref); sh.seen.push(ref); } ok = true; } }   /* an undo that arrives before its hand-out cancels it too */
    else if (t === 'note') { sh.note = S(op.text).replace(/[\u0000-\u0008\u000b-\u001f<>]/g, ' ').trim().slice(0, 500); ok = true; }
    else if (t === 'item') { const iid = itemId(item), name = clean(op.name, 40); if (iid && name && !known.has(iid) && known.size < MAX_ITEMS) { sh.extra.push({ id: iid, name, size: clean(op.size, 14) }); known.add(iid); ok = true; } else if (known.has(iid)) ok = true; }
    else if (t === 'lock') { sh.locked = { at: new Date(now).toISOString(), by: clean(by, 40) }; ok = true; }
    if (!ok) { refused.push(id); continue; }
    seen.add(id); sh.seen.push(id); done.push(id); changed = true;
  }
  sh.seen = sh.seen.slice(-600);
  return { sheet: sh, done, refused, changed };
}
/* per drink: brought (opening count) / given to the bar / in storage / returned sealed / opened = brought − returned (never below 0) */
export function sheetTotals(items, sheet) {
  const sh = sheet || emptySheet(), out = {};
  for (const o of Object.values(sh.outs || {})) out[o.item] = (out[o.item] || 0) + (Number(o.n) || 0);
  const rows = items.map(x => {
    const brought = sh.open && sh.open[x.id] != null ? Number(sh.open[x.id]) : null, given = out[x.id] || 0;
    const returned = sh.close && sh.close[x.id] != null ? Number(sh.close[x.id]) : null;
    return { id: x.id, name: x.name, size: x.size || '', listed: x.listed || 0, brought, given, storage: brought == null ? null : Math.max(0, brought - given), returned,
      opened: brought == null || returned == null ? null : Math.max(0, brought - returned) };
  });
  const sum = k => rows.reduce((t, r) => t + (Number(r[k]) || 0), 0);
  return { rows, total: { brought: sum('brought'), given: sum('given'), storage: sum('storage'), returned: sum('returned'), opened: sum('opened') } };
}
/* what the couple gets: only drinks that were at the hall */
export function summaryOf(items, sheet) {
  const t = sheetTotals(items, sheet);
  /* a drink she did not count at the end: what was not given to the bar is taken as returned */
  const rows = t.rows.filter(r => r.brought != null && (r.brought > 0 || r.given > 0)).map(r => { const returned = r.returned == null ? Math.max(0, r.brought - r.given) : r.returned; return { name: r.name, size: r.size, brought: r.brought, opened: Math.max(0, r.brought - returned), returned }; });
  const sum = k => rows.reduce((a, r) => a + r[k], 0);
  return { rows, total: { brought: sum('brought'), opened: sum('opened'), returned: sum('returned') }, note: S(sheet && sheet.note), closed_at: (sheet && sheet.locked && sheet.locked.at) || '', by: S(sheet && sheet.locked && sheet.locked.by).split(' ')[0] };
}
/* the payment row of the profit screen: which ₪ of an event are the alcohol add-on (ops-money.js classifyPay marks the line) */
export const isAlcoholDesc = d => /ניהול אלכוהול/.test(S(d));
/* the board's Grow description. Keeps clear of the words the other add-on readers look for (דייל…, נסיעות, שליחה נוספת). */
export const boardDesc = tok => `תוספת: ${ALCOHOL_LABEL} · ${S(tok).slice(0, 8)}`;
export const isBoardDesc = d => /^\s*תוספת:\s*ניהול אלכוהול/.test(S(d));

/* ── §2 I/O ──────────────────────────────────────────────────────────────── */
const kvJson = async (env, k) => pj(await env.RATE.get(k).catch(() => null) || 'null');
const put = (env, k, v) => env.RATE.put(k, JSON.stringify(v), { expirationTtl: TTL });
export const alcoholOf = (env, tok) => (env.RATE && TOK8.test(S(tok).slice(0, 8)) ? kvJson(env, 'alcohol:' + S(tok).slice(0, 8)) : Promise.resolve(null));
async function indexAdd(env, tok8) {
  const cur = new Set(pj(await env.RATE.get('alcoholidx').catch(() => null) || 'null') || []);
  if (cur.has(tok8)) return; cur.add(tok8);
  await env.RATE.put('alcoholidx', JSON.stringify([...cur].slice(-2000)));
}
const indexOf = async env => (pj(await env.RATE.get('alcoholidx').catch(() => null) || 'null') || []).filter(t => TOK8.test(t));
/* does the event have our hostesses? (the two records every hostess sale writes, read by key) */
export async function hasHostesses(env, token) {
  const [a, b] = await Promise.all([env.RATE.get('hostess:' + token).catch(() => null), env.RATE.get('hostessbook:' + token).catch(() => null)]);
  const n = v => { const x = pj(v || 'null'); return x ? (Number(x.n) > 0 || x.n == null) : false; };
  return n(a) || n(b);
}
/* the payment arrived: the one record of the purchase. A second notice of the same payment changes nothing. */
export async function grantAlcohol(env, { token, ref = '', phone = '', name = '', sum = '', src = 'board' }, d = {}) {
  if (!env.RATE || !TOKEN.test(S(token))) return null;
  const t8 = token.slice(0, 8), cur = await kvJson(env, 'alcohol:' + t8);
  if (cur && cur.ref && cur.ref === ref) return cur;
  const rec = { token, who: { name: clean(name, 60), phone: S(phone).replace(/\D/g, '').slice(0, 15) }, at: new Date(d.now ? d.now() : Date.now()).toISOString(), sum: Number(S(sum).replace(/[^\d.]/g, '')) || null, ref: S(ref).slice(0, 40), src, ...(cur ? { first: cur.first || { at: cur.at, ref: cur.ref } } : {}) };
  await put(env, 'alcohol:' + t8, rec); await indexAdd(env, t8);
  if (d.dirty) await d.dirty(env).catch(() => {});
  return rec;
}
/* /api/addon-pay kind 'alcohol': the price is set here, from what the event already has */
export async function alcoholQuote(env, token, d) {
  if (!alcoholOn(env)) return { ok: false, why: 'off' };
  if (await alcoholOf(env, token)) return { ok: false, why: 'already-bought' };
  const ev = await d.eventOf(env, token).catch(() => null);
  if (!ev || !DAY.test(S(ev.date))) return { ok: false, why: 'no-date' };
  if (!offerable(ev, d.now ? d.now() : Date.now())) return { ok: false, why: 'too-late' };
  if (!(await hasHostesses(env, token))) return { ok: false, why: 'no-hostesses' };   /* only for an event that has our hostesses */
  return { ok: true, with_hostess: true, item: { label: ALCOHOL_LABEL, n: 1, price: alcoholPrice() }, desc: boardDesc(token) };
}
/* the Grow notice of a board purchase (index.js applyAddon). A sum below the lowest price is not this add-on: nothing is switched on. */
export async function alcoholPaid(env, { token, ref, phone, name, sum, simulated }, d) {
  const paid = Number(S(sum).replace(/[^\d.]/g, '')) || 0;
  if (paid + 1 < ALCOHOL_PRICE) {
    await d.logEvent(env, { area: 'תשלום', action: 'תשלום על ניהול אלכוהול נמוך מהמחיר: לא הופעל', ok: false, review: true, phone, token, ref, detail: `₪${sum}` }).catch(() => {});
    return { ok: false, why: 'sum-too-low' };
  }
  await grantAlcohol(env, { token, ref, phone, name, sum, src: 'board' }, d);
  await d.logEvent(env, { area: 'תשלום', action: 'תוספת נרכשה: ניהול אלכוהול באירוע', ok: true, phone, token, ref, detail: `₪${sum}` }).catch(() => {});
  /* the Slack line of a bought add-on is the IPN's own (index.js, "שדרוג נרכש"): no second one from here */
  return { ok: true, kind: 'alcohol', token };
}
const viewList = l => ({ items: ((l && l.items) || []).map(x => ({ id: x.id, name: x.name, size: x.size || '', count: Number(x.count) || 0 })), at: (l && l.at) || '' });

/* the client board: POST {token, action: 'get' | 'list', items?} */
export async function handleAlcoholBoard(request, env, origin, d) {
  if (!env.RATE) return d.deny(503, 'kv-not-bound', origin);
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  /* 30/12: the marketing site asks whether the add-on is offered (no token, no data: the switch and the price only) */
  if (b.action === 'state' && !b.token) return d.okJson({ ok: true, on: alcoholOn(env), price: alcoholPrice() }, origin);
  const token = S(b.token).trim();
  if (!TOKEN.test(token) || !(await d.tokenRecord(env, token))) return d.deny(404, 'unknown-token', origin);
  const t8 = token.slice(0, 8), now = d.now ? d.now() : Date.now(), on = alcoholOn(env);
  const rec = await kvJson(env, 'alcohol:' + t8);
  if (!rec && !on) return d.okJson({ ok: true, on: false }, origin);
  const ev = await d.eventOf(env, token).catch(() => null);
  if (!rec) {
    const can = offerable(ev, now), withHostess = can ? await hasHostesses(env, token) : false;
    return d.okJson({ ok: true, on: true, bought: false, offer: can && withHostess ? { price: alcoholPrice(), with_hostess: true, label: ALCOHOL_LABEL } : null }, origin);
  }
  const editable = listEditable(ev, now);
  if (S(b.action) === 'list') {
    if (!editable) return d.okJson({ ok: false, why: 'closed', list: viewList(await kvJson(env, 'alclist:' + t8)) }, origin);
    if (await d.overBudget(env, 'rl:alclist:' + t8, 240, 3600)) return d.deny(429, 'slow-down', origin);
    const list = { items: normList(b.items), at: new Date(now).toISOString() };
    await put(env, 'alclist:' + t8, list);
    return d.okJson({ ok: true, saved: true, list: viewList(list), editable: true }, origin);
  }
  const [list, sheet, asg] = await Promise.all([kvJson(env, 'alclist:' + t8), kvJson(env, 'alcsheet:' + t8), kvJson(env, 'alcassign:' + t8)]);
  const day = (ev && ev.date) || (asg && asg.date) || '';
  const out = { ok: true, on, bought: true, list: viewList(list), editable, event: { date: day, time: (ev && ev.time) || '', name: (ev && ev.name) || '' } };
  if (summaryVisible(day, sheet, now)) out.summary = summaryOf(sheetItems(list, sheet), sheet);
  return d.okJson(out, origin);
}

/* the hostess calendar and the clients screen: {tok8: {phone}} of every event that bought the add-on; null when none did */
export async function alcoholJournal(env) {
  if (!env.RATE) return null;
  const ids = await indexOf(env); if (!ids.length) return null;
  const out = {};
  await Promise.all(ids.slice(-400).map(async t8 => { const [rec, asg] = await Promise.all([kvJson(env, 'alcohol:' + t8), kvJson(env, 'alcassign:' + t8)]); if (rec) out[t8] = { phone: asg && PHONE.test(S(asg.phone)) ? asg.phone : '' }; }));
  return Object.keys(out).length ? out : null;
}
/* admin: POST {admin_key, action: 'assign', tok8, phone, on} · {action: 'summary', tok8}
   One alcohol hostess per event, only on an event that bought the add-on, never one of the event's regular hostesses.
   Assigning sends nothing. Her shift (hostess-pay.js) starts one hour before the event and ends at 00:00 unless the hours are corrected. */
export async function handleAlcoholAdmin(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!d.isAdmin(env, b.admin_key)) return d.deny(403, 'bad-admin-key', origin);
  if (!env.RATE) return d.deny(503, 'kv-not-bound', origin);
  if (d.access) { const acc = await d.access(request, env, b.admin_key); if (!acc || !acc.lead) return d.deny(403, 'not-allowed', origin); }
  /* the admin quote builder asks whether the add-on is offered now (the switch), so it shows the option only then */
  if (S(b.action) === 'state') return d.okJson({ ok: true, on: alcoholOn(env) }, origin);
  const t8 = S(b.tok8), now = d.now ? d.now() : Date.now();
  if (!TOK8.test(t8)) return d.deny(400, 'bad-event', origin);
  const rec = await kvJson(env, 'alcohol:' + t8);
  if (S(b.action) === 'summary') {
    if (!rec) return d.okJson({ ok: false, why: 'not-bought' }, origin);
    const [list, sheet, asg] = await Promise.all([kvJson(env, 'alclist:' + t8), kvJson(env, 'alcsheet:' + t8), kvJson(env, 'alcassign:' + t8)]);
    return d.okJson({ ok: true, purchase: { at: rec.at, sum: rec.sum, src: rec.src }, hostess: asg ? { phone: asg.phone, date: asg.date } : null, list: viewList(list), locked: !!(sheet && sheet.locked), summary: sheet ? summaryOf(sheetItems(list, sheet), sheet) : null }, origin);
  }
  if (S(b.action) !== 'assign' || !PHONE.test(S(b.phone))) return d.deny(400, 'bad-input', origin);
  const phone = S(b.phone), cur = await kvJson(env, 'alcassign:' + t8);
  const answer = async (extra) => d.okJson({ ok: !extra.why, ...extra, alcohol: await alcoholJournal(env) }, origin);
  if (!b.on) {
    if (!cur || cur.phone !== phone) return answer({ changed: false });
    await env.RATE.delete('alcassign:' + t8);
    await d.syncShift(env, { tok8: t8, phone, on: false }).catch(() => {});
    if (d.dirty) await d.dirty(env).catch(() => {});
    return answer({ changed: true, on: false });
  }
  if (!rec) return answer({ changed: false, why: 'not-bought' });
  if (!(await env.RATE.get('staff:' + phone).catch(() => null))) return answer({ changed: false, why: 'not-staff' });
  const regular = await kvJson(env, 'hostassign:' + t8);
  if (Array.isArray(regular) && regular.includes(phone)) return answer({ changed: false, why: 'regular-hostess' });
  if (cur && cur.phone === phone) return answer({ changed: false });
  const ev = rec.token ? await d.eventOf(env, rec.token).catch(() => null) : null;
  const date = (ev && DAY.test(S(ev.date)) && ev.date) || (DAY.test(S(b.date)) ? b.date : '');
  if (!date) return answer({ changed: false, why: 'no-date' });
  if (cur && cur.phone) await d.syncShift(env, { tok8: t8, phone: cur.phone, on: false }).catch(() => {});   /* exactly one: the new one replaces her */
  const name = clean((ev && ev.name) || b.name, 80), city = clean((ev && ev.city) || b.city, 40), time = normHm(ev && ev.time);
  await put(env, 'alcassign:' + t8, { phone, date, time, name, city, at: new Date(now).toISOString(), by: clean(b.who, 40) });
  await d.syncShift(env, { tok8: t8, phone, on: true, date, name, city });
  /* her role and the default hours ride on the same shift record the pay screen and the profit calculation read */
  const sk = `hostshift:${t8}:${phone}`, sh = await kvJson(env, sk);
  if (sh) await env.RATE.put(sk, JSON.stringify({ ...sh, role: 'alcohol', ...shiftDefault(time) }), { expirationTtl: 3 * 365 * 86400 });
  if (d.dirty) await d.dirty(env).catch(() => {});
  return answer({ changed: true, on: true });
}

/* the alcohol events of one hostess, each with where its day stands (before / open / after) */
async function barEvents(env, phone, now) {
  const out = [];
  for (const t8 of (await indexOf(env)).slice(-400)) {
    const asg = await kvJson(env, 'alcassign:' + t8); if (!asg || asg.phone !== phone) continue;
    out.push({ tok8: t8, date: asg.date, name: S(asg.name), city: S(asg.city), time: S(asg.time), state: barWindow(asg.date, now) });
  }
  return out.sort((a, b) => S(a.date).localeCompare(S(b.date)));
}
/* the hostess's phone (bar.html): POST {s, action: 'who' | 'load' | 'sync', ops?}
   s = her own link id (staff.html). The event is hers by the alcohol assignment; the board token never leaves the Worker. */
export async function handleBar(request, env, origin, d) {
  if (!env.RATE) return d.deny(503, 'kv-not-bound', origin);
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  const sid = S(b.s).toLowerCase(); const phone = SID.test(sid) ? await env.RATE.get('staffsid:' + sid) : '';
  const st = phone ? await kvJson(env, 'staff:' + phone) : null;
  if (!st) return d.deny(403, 'bad-link', origin);
  if (await d.overBudget(env, 'rl:bar:' + phone, 6000, 3600)) return d.deny(429, 'slow-down', origin);
  const now = d.now ? d.now() : Date.now(), who = S(st.name).split(' ')[0];
  const evs = await barEvents(env, phone, now), ev = evs.find(e => e.state === 'open');
  if (S(b.action) === 'who') return d.okJson({ ok: true, name: who, has: !!ev }, origin);
  if (!ev) { const next = evs.find(e => e.state === 'before'); return d.okJson({ ok: true, none: true, name: who, next: next ? { date: next.date, name: next.name } : null }, origin); }
  const t8 = ev.tok8, list = await kvJson(env, 'alclist:' + t8);
  let sheet = (await kvJson(env, 'alcsheet:' + t8)) || emptySheet(), done = [], refused = [];
  if (S(b.action) === 'sync' && Array.isArray(b.ops) && b.ops.length) {
    const r = applyOps(sheet, b.ops, { items: sheetItems(list, sheet), now, by: st.name });
    done = r.done; refused = r.refused;
    if (r.changed) {
      sheet = r.sheet; await put(env, 'alcsheet:' + t8, sheet);
      if (sheet.locked && r.done.length && b.ops.some(o => o && o.t === 'lock' && r.done.includes(o.id))) await d.logEvent(env, { area: 'דיילות', action: `ניהול אלכוהול: הגיליון נסגר ונמסר · ${st.name || phone}`, ok: true, phone, token: t8 }).catch(() => {});
    }
  }
  const items = sheetItems(list, sheet), t = sheetTotals(items, sheet);
  return d.okJson({ ok: true, name: who, event: { name: ev.name, date: ev.date, city: ev.city, time: ev.time }, rows: t.rows, total: t.total,
    outs: Object.entries(sheet.outs || {}).map(([id, o]) => ({ id, item: o.item, n: o.n, at: o.at })).sort((x, y) => y.at - x.at).slice(0, 200),
    note: sheet.note || '', locked: sheet.locked ? { at: sheet.locked.at } : null, done, refused }, origin);
}
