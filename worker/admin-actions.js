/* ============================================================================
   ishur.io · admin-actions.js · the routine operations the owner presses himself (05/12/2026)
   ----------------------------------------------------------------------------
   POST /api/admin/action {admin_key, token, action, confirm?, …}   (ניהול לקוח → פעולות, next/clients.html)

     action            who            what it writes (nothing new is invented: the same keys the schedulers already read)
     status            owner/manager  nothing · what is pending for this event
     call-round        owner/manager  callround:<token> = {at, guest_ids, note, set_at, by}   (read by drainCallRounds, index.js)
     call-round-cancel owner/manager  deletes a callround:<token> that has not opened yet
     retry-failed      owner/manager  drops wferr:/gday: of the refused guests and wave:<token>:<w>, sets pacer:pending
                                      (exactly the reopen step of the daily auto-retry; strikes and dead numbers are kept)
     invoice-number    owner          invoice:<token>:m<number>   (beside the issued invoice, like invoice-make's extra ones; the
                                      issued invoice:<token> is never touched, so no reader takes a typed number for a document)
     pay-wait          owner          paywait:<token> = {at, by}   (a label only: it blocks and opens nothing; shown only while unpaid)

   Rules held here, whatever the screen does:
   · isAdmin() is true for every signed-in person, so the role comes from crew.js accessOf(): sending and calling =
     the owner or the manager, money = the owner.
   · An action only SCHEDULES. This module has no send and no dial dependency at all: the call round is opened by
     drainCallRounds on its day and dialled by Shir inside the call window; the refused guests are sent again by the
     pacer inside the send window. Never on Shabbat, because those schedulers never run then.
   · Two steps: the first request answers what will happen and the confirm word, only the second one (confirm = that
     word) writes. The numbers are computed again on the second request, never taken from the browser.
   · A past, cancelled or stopped event gets nothing.
   · Every write leaves one journal line with who did it.

   deps: { access(request, env, key) → {me, owner, lead}|null, okJson, deny, logEvent(env, row),
           snapshot(env) → raw|null, undelivered(env, raw) → {<token>: {list:[{phone, wave, kind}]}},
           blastsOff(env) → bool, now() → ms }
   ========================================================================== */
import { planKeyOf, planMaxCallTries } from './dashboard.js';
import { isNoContactDay, sendWindowState } from './shir.js';
import { dateGuard, ilHM } from './send-plan.js';
import { retryDayAllowed } from './eventday.js';
import { normPhone, isIlMobile } from './lib.js';
import { noteReopen } from './undelivered.js';

const TOKEN_RE = /^[0-9a-f-]{36}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const INV_RE = /^[0-9A-Za-z][0-9A-Za-z\-\/]{0,19}$/;
export const ROUND_TTL = 60 * 86400, INV_TTL = 400 * 86400, WAIT_TTL = 400 * 86400;
export const WORDS = { 'call-round': 'סבב', 'call-round-cancel': 'ביטול', 'retry-failed': 'שליחה', 'invoice-number': 'חשבונית', 'pay-wait': 'ממתין' };
export const NEEDS = { status: 'lead', 'call-round': 'lead', 'call-round-cancel': 'lead', 'retry-failed': 'lead', 'invoice-number': 'owner', 'pay-wait': 'owner' };
export const SCOPE_HE = { noanswer: 'מי שלא ענה בכלל', open: 'כל מי שאין לו תשובה סופית (לא ענו + אולי)' };
/* the short plain line the screen shows; never a code, never the word "error" */
export const WHY_HE = {
  'not-allowed': 'הפעולה הזו לא פתוחה למשתמש הזה',
  'bad-date': 'צריך לבחור תאריך', 'date-in-past': 'אי אפשר תאריך שעבר', 'too-late-today': 'היום כבר אחרי 19:00, בחרו יום אחר',
  'not-call-day': 'שיר מחייגת בימים א׳ עד ה׳, בחרו יום אחר', 'no-contact-day': 'ביום הזה לא מתקשרים (חג או יום זיכרון)',
  'after-event': 'התאריך אחרי האירוע', 'event-passed': 'האירוע כבר עבר', 'event-cancelled': 'האירוע מבוטל',
  'event-stopped': 'האירוע עצור. משחררים אותו קודם', 'no-calls-in-plan': 'בחבילה אין שיחות. סבב בתוספת נותנים מ״תוספות ושדרוגים״',
  'round-pending': 'כבר יש סבב שממתין ליום שלו', 'no-round': 'אין סבב שממתין', 'nobody': 'אין למי',
  'too-close': 'מיום לפני האירוע כבר לא שולחים שוב הזמנה', 'blasts-off': 'שליחות ידניות כבויות במסך האוטומציות',
  'bad-number': 'מספר חשבונית: עד 20 ספרות או אותיות', 'already-paid': 'האירוע כבר מסומן כשולם',
  'not-found': 'האירוע לא נמצא', 'no-list': 'רשימת האורחים לא נטענה, נסו שוב בעוד דקה',
};

const jp = s => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const ilDay = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(ms));
const dowOf = date => { const [y, m, d] = date.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
const validDate = v => { if (!DATE_RE.test(String(v || ''))) return false; const [y, m, d] = v.split('-').map(Number), t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d; };
const ddmm = d => (DATE_RE.test(String(d || '')) ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : String(d || ''));
const cell = (r, i) => String((r || [])[i] ?? '').trim();
export const whoOf = acc => String((acc && acc.me && (acc.me.name || acc.me.email)) || 'מנהל').slice(0, 40) + (acc && acc.me && acc.me.email ? ` (${acc.me.email})` : '');

/* the day the pacer will really send on: today while the send window is open (or still opens today), else the next day it opens */
export function nextSendDay(now) {
  for (let i = 0; i <= 5 * 96; i++) { const t = now + i * 15 * 60e3; if (sendWindowState(new Date(t)).open) return ilDay(t); }
  return '';
}
/* ── the event, read from the snapshot (pure) ── */
export function eventOf(raw, token) {
  const ev = ((raw && raw.events && raw.events.values) || []).find(r => cell(r, 1) === token);
  if (!ev) return null;
  return { row: ev, name: cell(ev, 34) || cell(ev, 2) || token.slice(0, 8), date: cell(ev, 6).slice(0, 10), cancelled: cell(ev, 27) === 'כן', paid: cell(ev, 7) === 'כן', ownCap: planMaxCallTries(planKeyOf(ev)) };
}
/* who a call round rings (pure): never a final answer, never abroad, never one who asked not to be called */
export function roundGuests(raw, token, scope) {
  const out = [];
  for (const g of (raw && raw.guests && raw.guests.values) || []) {
    if (cell(g, 28) !== token || !cell(g, 2)) continue;
    const rsvp = cell(g, 15);
    if (rsvp === 'מגיע' || rsvp === 'לא מגיע') continue;
    if (scope === 'noanswer' && rsvp) continue;
    if (!isIlMobile(normPhone(cell(g, 4)))) continue;
    if (/לא להתקשר/.test(cell(g, 22))) continue;
    out.push(cell(g, 2));
  }
  return [...new Set(out)];
}
async function stoppedWhy(env, token) {
  const [hold, stop, inactive] = await Promise.all(['hold:', 'clientstop:', 'inactive:'].map(p => env.RATE.get(p + token).catch(() => null)));
  return hold || stop || inactive ? 'event-stopped' : '';
}
/* the event may get something new today → '' or the refusal */
export async function eventGate(env, ev, today) {
  if (!ev) return 'not-found';
  if (ev.cancelled) return 'event-cancelled';
  if (DATE_RE.test(ev.date) && ev.date < today) return 'event-passed';
  return stoppedWhy(env, ev.token);
}

/* ── call-round: what would be written, or why not ── */
export async function planRound(env, raw, token, b, { today, hm }) {
  const ev = eventOf(raw, token); if (ev) ev.token = token;
  const gate = await eventGate(env, ev, today); if (gate) return { error: gate };
  const at = String(b.at || '').trim();
  if (!validDate(at)) return { error: 'bad-date' };
  const dg = dateGuard(at, { today, hm }); if (dg) return { error: dg };
  if (dowOf(at) >= 5) return { error: 'not-call-day' };        /* Friday and Shabbat: the brief is Sun–Thu */
  if (isNoContactDay(at)) return { error: 'no-contact-day' };
  if (DATE_RE.test(ev.date) && at > ev.date) return { error: 'after-event' };
  for (const k of ['nocalls:', 'callstop:']) if (await env.RATE.get(k + token).catch(() => null)) return { error: 'event-stopped' };   /* the dialer skips both */
  /* a plan without calls of its own is dialled only through its add-on record (send-plan.js addonDialOk), which this round does not move */
  if (!ev.ownCap) return { error: 'no-calls-in-plan' };
  const cur = jp(await env.RATE.get('callround:' + token).catch(() => null));
  if (cur && !cur.done) return { error: 'round-pending', pending: { at: cur.at, n: (cur.guest_ids || []).length } };
  const scope = b.scope === 'open' ? 'open' : 'noanswer';
  const ids = roundGuests(raw, token, scope).slice(0, 900);
  if (!ids.length) return { error: 'nobody' };
  return { ev, at, scope, ids, replaces: cur && cur.done ? String(cur.at || '') : '' };
}

/* ── retry-failed: who is reopened (never the dead numbers) ── */
export async function planRetry(env, raw, token, d, { today, now }) {
  if (d.blastsOff && await d.blastsOff(env)) return { error: 'blasts-off' };
  const ev = eventOf(raw, token); if (ev) ev.token = token;
  const gate = await eventGate(env, ev, today); if (gate) return { error: gate };
  /* 25/11 rule: no invitation again on the day before the event or on its day. Pressed at night, the message leaves on the next send day */
  const sendDay = nextSendDay(now) || today;
  if (!retryDayAllowed(ev.date, sendDay)) return { error: 'too-close' };
  const all = ((await d.undelivered(env, raw)) || {})[token];
  const list = ((all && all.list) || []).filter(g => g && g.phone && /^[123]$/.test(String(g.wave)));
  const open = list.filter(g => g.kind !== 'dead'), dead = list.length - open.length;
  if (!open.length) return { error: 'nobody', dead };
  return { ev, open, dead, sendDay, waves: [...new Set(open.map(g => String(g.wave)))].sort() };
}

/* the reopen step itself (the same keys the daily retry drops). 29/12: also used by a board send to "only who failed",
   and it leaves the day's count for the send board (undelivered.js noteReopen) */
export async function applyRetry(env, token, p, today) {
  for (const g of p.open) for (const k of [`wferr:${token}:${g.wave}:${g.phone}`, `gday:${g.phone}:${today}`]) await env.RATE.delete(k).catch(() => {});
  for (const w of p.waves) await env.RATE.delete(`wave:${token}:${w}`).catch(() => {});
  await env.RATE.put('pacer:pending', today, { expirationTtl: 86400 }).catch(() => {});
  await noteReopen(env, p.sendDay || today, token, p.open).catch(() => {});
}

export async function handleAdminAction(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  const key = b.admin_key || request.headers.get('x-admin-key') || '';
  const acc = await d.access(request, env, key);
  if (!acc) return d.deny(403, 'bad-admin-key', origin);
  const action = String(b.action || ''), need = NEEDS[action];
  if (!need) return d.deny(400, 'bad-action', origin);
  if (!acc[need]) return d.deny(403, 'not-allowed', origin);
  const token = String(b.token || '').trim();
  if (!TOKEN_RE.test(token) || !env.RATE) return d.deny(400, 'bad-token', origin);
  const now = d.now ? d.now() : Date.now(), today = ilDay(now), hm = ilHM(new Date(now)), who = whoOf(acc);
  const no = (error, extra = {}) => d.okJson({ ok: false, applied: false, error, he: WHY_HE[error] || 'לא בוצע', ...extra }, origin);
  const ask = (title, body, danger = false) => d.okJson({ ok: true, applied: false, confirm_required: WORDS[action], title, body, danger }, origin);
  const confirmed = String(b.confirm ?? '') === WORDS[action];
  const journal = row => d.logEvent(env, { ok: true, token, ...row, detail: `${who} · ${row.detail || ''}`.slice(0, 400) }).catch(() => {});

  const manualNums = async () => { const l = await env.RATE.list({ prefix: `invoice:${token}:m`, limit: 50 }).catch(() => ({ keys: [] })); return (l.keys || []).map(k => k.name.slice(`invoice:${token}:m`.length)).filter(Boolean); };
  if (action === 'status') {
    const [round, wait, inv] = await Promise.all([env.RATE.get('callround:' + token), acc.owner ? env.RATE.get('paywait:' + token) : null, acc.owner ? env.RATE.get('invoice:' + token) : null].map(p => Promise.resolve(p).catch(() => null)));
    const r = jp(round), i = jp(inv);
    let money = {};
    if (acc.owner) {
      /* "ממתין לתשלום" is a label of an unpaid event: once the event is marked paid it is not shown (the key just ages out) */
      const ev = jp(wait) ? eventOf(await d.snapshot(env).catch(() => null), token) : null;
      money = { pay_wait: !!(jp(wait) && !(ev && ev.paid)), invoice_number: i ? String(i.number || i.num || '') : '', manual_numbers: await manualNums() };
    }
    return d.okJson({ ok: true, role: { owner: !!acc.owner, lead: !!acc.lead },
      round: r ? { at: String(r.at || ''), n: (r.guest_ids || []).length, done: !!r.done, by: String(r.by || '') } : null, ...money }, origin);
  }

  if (action === 'invoice-number') {
    const number = String(b.number || '').trim();
    if (!INV_RE.test(number)) return no('bad-number');
    const main = jp(await env.RATE.get('invoice:' + token).catch(() => null));
    const mainNum = main ? String(main.number || main.num || '') : '';
    const k = `invoice:${token}:m${number}`;
    if (mainNum === number || await env.RATE.get(k).catch(() => null)) return d.okJson({ ok: true, applied: true, unchanged: true, number }, origin);
    if (!confirmed) return ask(`לרשום חשבונית מספר ${number} על האירוע?`, (mainNum ? `על האירוע כבר רשומה חשבונית ${mainNum}. היא נשארת, והמספר החדש נרשם לידה. ` : '') + 'נרשם מספר בלבד. לא מופקת חשבונית ולא נשלח דבר ללקוח.');
    await env.RATE.put(k, JSON.stringify({ number, at: new Date(now).toISOString(), manual: true, addon: true, kind: 'מספר חשבונית ידני', by: who }), { expirationTtl: INV_TTL });
    await journal({ area: 'תשלום', action: 'מספר חשבונית נרשם ידנית', ref: number, detail: `חשבונית ${number}` });
    return d.okJson({ ok: true, applied: true, number }, origin);
  }

  /* everything below reads the list */
  const raw = await d.snapshot(env).catch(() => null);
  if (!raw) return no('no-list');

  if (action === 'pay-wait') {
    const ev = eventOf(raw, token); if (!ev) return no('not-found');
    const cur = !!jp(await env.RATE.get('paywait:' + token).catch(() => null)) && !ev.paid;
    const on = typeof b.on === 'boolean' ? b.on : !cur;
    if (on && ev.paid) return no('already-paid');
    if (on === cur) return d.okJson({ ok: true, applied: true, unchanged: true, pay_wait: cur }, origin);
    if (!confirmed) return ask(on ? `לסמן את ${ev.name} כ״ממתין לתשלום״?` : `להסיר מ${ev.name} את הסימון ״ממתין לתשלום״?`, 'סימון בלבד: לא עוצר ולא פותח שליחות, ולא נשלח דבר ללקוח.');
    if (on) await env.RATE.put('paywait:' + token, JSON.stringify({ at: new Date(now).toISOString(), by: who }), { expirationTtl: WAIT_TTL });
    else await env.RATE.delete('paywait:' + token);
    await journal({ area: 'תשלום', action: on ? 'סומן ממתין לתשלום' : 'הוסר הסימון ממתין לתשלום', detail: ev.name });
    return d.okJson({ ok: true, applied: true, pay_wait: on }, origin);
  }

  if (action === 'call-round-cancel') {
    const cur = jp(await env.RATE.get('callround:' + token).catch(() => null));
    if (!cur || cur.done) return no('no-round');
    if (!confirmed) return ask('לבטל את סבב השיחות שנקבע?', `הסבב של ${ddmm(cur.at)} (${(cur.guest_ids || []).length} אורחים) לא ייפתח.`, true);
    await env.RATE.delete('callround:' + token);
    await journal({ area: 'שיחות', action: 'סבב שיחות נוסף בוטל לפני שנפתח', detail: `${cur.at} · ${(cur.guest_ids || []).length} אורחים` });
    return d.okJson({ ok: true, applied: true }, origin);
  }

  if (action === 'call-round') {
    const p = await planRound(env, raw, token, b, { today, hm });
    if (p.error) return no(p.error, p.pending ? { pending: p.pending, he: `${WHY_HE[p.error]} (${ddmm(p.pending.at)}, ${p.pending.n} אורחים)` } : {});
    if (!confirmed) return ask(`לקבוע סבב שיחות נוסף ל${p.ev.name}?`,
      `${p.ids.length} אורחים (${SCOPE_HE[p.scope]}) ייכנסו לתור של שיר ב-${ddmm(p.at)} מ-09:00, והיא מחייגת רק בחלון השיחות. מי שיענה עד אז לא יקבל שיחה. שום דבר לא יוצא עכשיו.` + (p.replaces ? ` הסבב הקודם (${ddmm(p.replaces)}) יוחלף בלוח.` : ''));
    const job = { at: p.at, guest_ids: p.ids, note: String(b.note || SCOPE_HE[p.scope]).slice(0, 120), set_at: new Date(now).toISOString(), by: who };
    await env.RATE.put('callround:' + token, JSON.stringify(job), { expirationTtl: ROUND_TTL });
    await journal({ area: 'שיחות', action: 'סבב שיחות נוסף נקבע', detail: `${p.ev.name} · ${p.at} · ${p.ids.length} אורחים · ${SCOPE_HE[p.scope]}` });
    return d.okJson({ ok: true, applied: true, round: { at: p.at, n: p.ids.length, scope: p.scope } }, origin);
  }

  /* retry-failed */
  const p = await planRetry(env, raw, token, d, { today, now });
  if (p.error) return no(p.error, p.error === 'nobody' && p.dead ? { he: `אין למי: ${p.dead} מספרים שנפסלו סופית לא נשלחים שוב`, dead: p.dead } : {});
  if (!confirmed) return ask(`לשלוח שוב למי שלא קיבל ב${p.ev.name}?`,
    `${p.open.length} אורחים (גל ${p.waves.join(', ')}) חוזרים לתור. ההודעה יוצאת ${p.sendDay === today ? 'היום, בחלון השליחה' : 'ב-' + ddmm(p.sendDay) + ', כשחלון השליחה נפתח'}, לא בלילה ולא בשבת.` + (p.dead ? ` ${p.dead} מספרים שנפסלו סופית לא נשלחים שוב.` : ''));
  await applyRetry(env, token, p, today);
  await journal({ area: 'שליחה', action: 'שליחה חוזרת למי שנכשל נקבעה', detail: `${p.ev.name} · ${p.open.length} אורחים · גל ${p.waves.join(', ')}${p.dead ? ` · ${p.dead} פסולים לא נכללו` : ''}` });
  return d.okJson({ ok: true, applied: true, reopened: p.open.length, waves: p.waves, dead: p.dead, send_day: p.sendDay }, origin);
}

/* ── "סימון שולם" (crm.js mark_paid) opens every send of the event: the owner only (05/12).
   Called before handleCrm with a CLONE of the request → a 403 Response, or null to let the request through. ── */
export async function crmMoneyGate(request, env, origin, pathname, d) {
  if (request.method !== 'POST' || !/^\/api\/crm\/clients\/[^/]+\/action$/.test(pathname)) return null;
  let b = {}; try { b = await request.clone().json(); } catch { return null; }
  if (String(b.action || '') !== 'mark_paid') return null;
  const key = b.admin_key || request.headers.get('x-admin-key') || String(request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const acc = await d.access(request, env, key);
  return acc && acc.owner ? null : d.deny(403, 'not-allowed', origin);
}
