/* ============================================================================
   ishur.io · task-notify.js · "a new task was given to you" (16/12/2026)
   ----------------------------------------------------------------------------
   Richard: a task has an urgency (דחוף / היום / בזמן הקרוב / השבוע / ללא דחיפות), and the person
   it is given to hears about it. He also said there are too many channels, so:

     push      our own app push to the assignee's devices (staff-push.js pushTask). The default.
               Off with the push's own switch, cfg:staff_push "0".
     WhatsApp  from Noa's number, to the phone on the user record (user:<email>.phone).
               OFF by default; cfg:task_wa "1" turns it on. A closed 24h window goes through
               wa-hold.js (the text is kept, the template nudge goes out).
     Slack     the line it always was (teamissues.js notify); cfg:task_slack "0" turns it off.

   When (both channels, one rule): 09:00-21:00 Israel time at once. Outside those hours only an
   `urgent` task goes at once; the rest wait in ONE KV document and go at the first tick after
   09:00. From Friday 14:00 to Sunday 06:00 (shabbatHold) nothing goes, urgent included.

   KV taskwaq = [{id, at}]   oldest first, at most 100 (one document; never a key listing)
   Every sender comes in through `d` (index.js taskDeps), so a test never sends:
     d.pushTask(env, email, id, {now}) · d.sendText(env, to, text) · d.sendTemplate(...) ·
     d.shabbatHold(now) · d.ownerPhone · d.getItem(env, id) (the drain re-reads the task)
   ========================================================================== */
import { normPhone } from './lib.js';
import { getUser, normEmail } from './auth.js';
import { holdIfClosed } from './wa-hold.js';

export const URGENCIES = ['urgent', 'today', 'soon', 'week', 'none'];
export const URGENCY_HE = { urgent: 'דחוף', today: 'היום', soon: 'בזמן הקרוב', week: 'השבוע', none: 'ללא דחיפות' };
export const urgencyOf = v => (URGENCIES.includes(v) ? v : 'none');
export const urgencyRank = v => URGENCIES.indexOf(urgencyOf(v));
/* the list order: urgency first; the caller's own order decides between two of the same urgency */
export const byUrgency = (a, b) => urgencyRank(a && (a.urgency || a.urg)) - urgencyRank(b && (b.urgency || b.urg));

const QKEY = 'taskwaq', QMAX = 100;
const clean = (v, n) => String(v == null ? '' : v).replace(/[<>]/g, '').replace(/\r/g, '').trim().slice(0, n);
const pj = v => { try { return JSON.parse(v); } catch { return null; } };
export const ilHour = (now = Date.now()) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hourCycle: 'h23' }).format(new Date(now)));
export const dayHours = (now = Date.now()) => { const h = ilHour(now); return h >= 9 && h < 21; };
/* may the notice of this task go out right now? */
export const mayNow = (it, now, shabbat) => !shabbat && (urgencyOf(it && it.urgency) === 'urgent' || dayHours(now));

/* the WhatsApp text: plain, short, no emoji */
export function taskWaText(it, openerName) {
  const u = urgencyOf(it.urgency), body = clean(it.text, 300);
  return [`משימה חדשה מ${clean(openerName, 40)}: ${clean(it.title, 120)}`, u !== 'none' ? 'דחיפות: ' + URGENCY_HE[u] : '', body, 'https://ishur.io/next/admin.html#team=' + it.id].filter(Boolean).join('\n');
}
async function nameOf(env, email) { const u = await getUser(env, email).catch(() => null); return (u && u.name) ? clean(u.name, 40) : String(email || '').split('@')[0]; }
const cfg = (env, k) => env.RATE.get(k).catch(() => null);
async function readQ(env) { const a = pj(await env.RATE.get(QKEY).catch(() => null)); return Array.isArray(a) ? a : []; }

/* the two channels, now. Returns what each one did. */
async function deliver(env, it, d, now, shabbat) {
  const out = { push: null, wa: null };
  const to = normEmail(it.assignee);
  if (typeof d.pushTask === 'function') { try { out.push = await d.pushTask(env, to, it.id, { now }); } catch { out.push = { ok: false, why: 'error' }; } }
  if (typeof d.sendText === 'function' && (await cfg(env, 'cfg:task_wa')) === '1') {
    const u = await getUser(env, to).catch(() => null), phone = normPhone((u && u.phone) || '');
    if (!phone) out.wa = { ok: false, why: 'no-phone' };
    else {
      try {
        const text = taskWaText(it, await nameOf(env, it.opener));
        let r = await holdIfClosed(env, phone, text, { ownerPhone: d.ownerPhone, sendTemplate: d.sendTemplate, shabbat, now, team: true });
        if (!r) r = await d.sendText(env, phone, text);
        out.wa = r && r.ok ? { ok: true, ...(r.held ? { held: true, asked: !!r.asked } : {}) } : { ok: false, why: String((r && r.error) || 'failed').slice(0, 80) };
      } catch { out.wa = { ok: false, why: 'error' }; }
    }
  }
  return out;
}

/* a task was just created. Own task → nothing. Never throws. */
export async function announceTask(env, it, d = {}, now = Date.now()) {
  try {
    if (!env || !env.RATE || !it || !it.id || !it.assignee || normEmail(it.assignee) === normEmail(it.opener)) return { ok: false, why: 'own-task' };
    if (typeof d.pushTask !== 'function' && typeof d.sendText !== 'function') return { ok: false, why: 'no-sender' };
    /* no clock for Shabbat handed in → wait rather than risk starting a conversation on Shabbat */
    const shabbat = typeof d.shabbatHold === 'function' ? !!d.shabbatHold(now) : true;
    if (!mayNow(it, now, shabbat)) {
      const q = (await readQ(env)).filter(x => x && x.id !== it.id);
      q.push({ id: it.id, at: new Date(now).toISOString() });
      await env.RATE.put(QKEY, JSON.stringify(q.slice(-QMAX)), { expirationTtl: 7 * 86400 });
      return { ok: true, queued: true, why: shabbat ? 'shabbat' : 'night' };
    }
    return { ok: true, queued: false, ...(await deliver(env, it, d, now, shabbat)) };
  } catch { return { ok: false, why: 'error' }; }
}

/* the cron tick: what waited goes out, oldest first, one notice per task. An entry leaves the queue BEFORE its send
   (a failed send is not repeated: the task is in the panel and in the in-app list anyway). */
export async function drainTaskQueue(env, d = {}, now = Date.now()) {
  if (!env || !env.RATE || typeof d.getItem !== 'function') return { sent: 0, left: 0 };
  const q = await readQ(env);
  if (!q.length) return { sent: 0, left: 0 };
  const shabbat = typeof d.shabbatHold === 'function' ? !!d.shabbatHold(now) : true;
  const items = [];
  for (const x of q) items.push({ x, it: await d.getItem(env, x.id).catch(() => null) });
  /* gone, closed or already done: dropped. Not allowed yet (night, Shabbat): stays. */
  const live = items.filter(r => r.it && (r.it.status === 'open' || r.it.status === 'in_progress'));
  const go = live.filter(r => mayNow(r.it, now, shabbat)), stay = live.filter(r => !mayNow(r.it, now, shabbat));
  if (go.length || stay.length !== q.length) {
    if (stay.length) await env.RATE.put(QKEY, JSON.stringify(stay.map(r => r.x)), { expirationTtl: 7 * 86400 });
    else await env.RATE.delete(QKEY);
  }
  let sent = 0;
  for (const r of go) { await deliver(env, r.it, d, now, shabbat).catch(() => null); sent++; }
  return { sent, left: stay.length };
}
