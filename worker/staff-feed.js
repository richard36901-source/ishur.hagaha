/* ============================================================================
   ishur.io · staff-feed.js · the in-page alert of the back office (06/12/2026)
   ----------------------------------------------------------------------------
   Richard: a small pill at the top centre of an open back-office page, for three things only (everything else is in
   Slack): a task that was given to me, a new lead, a sale or an upgrade. The page part is assets/staff-island.js.

     KV stafffeed   { ev: [{ n, id, ts, kind, for, title, body, url, amount? }] }   ONE value, the last 50
                    (never one key per event: list() lags its own writes, so keys cannot be counted)
       n     a number that only grows (the clock, or the last n + 1): the page's cursor
       id    'task:<id>' · 'lead:m<monday item>' · 'sale:<ref>' · 'upgrade:<ref>': the same thing is never stored twice
       kind  'task' | 'lead' | 'sale' | 'upgrade'
       for   an address (that person only) · 'leads' (whoever opens the leads page) · 'all' (everyone signed in)
       amount  money, kept apart from the text; only the owner ever gets it back

     POST /api/staff-feed {admin_key, cursor?}  →  { ok, signed_in, cursor, events }
       the person is the signed-in address (x-ishur-user, set only by the sign-in gate). The shared key alone is nobody:
       it gets no events. No cursor = "where is the end": the cursor comes back and no event with it.

   Two writes that land in the same moment can drop one of the two events (one value, read then written).
   Nothing here sends a message to anyone. An emit never throws into the path that called it.
   ========================================================================== */
import { normEmail, getUser } from './auth.js';
import { rolesOf, pagesFor } from './roles.js';
import { accessOf } from './crew.js';

export const KEY = 'stafffeed', MAX = 50, FRESH_MS = 15 * 60e3, PER_POLL = 5;
export const KINDS = ['task', 'lead', 'sale', 'upgrade'];
const pj = v => { try { return JSON.parse(v); } catch { return null; } };
const clean = (v, n) => String(v == null ? '' : v).replace(/[<>\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
export const firstName = v => clean(v, 60).split(' ')[0].slice(0, 24);
/* what was bought, without a price: the text goes to every worker, the money does not */
export const noMoney = v => clean(String(v == null ? '' : v).replace(/·\s*[0-9a-f]{8}\s*$/, '').replace(/₪\s*[\d.,]+|[\d.,]+\s*(?:₪|ש["״']?ח|שקל(?:ים)?)/g, ' ').replace(/נסיעות\s*\d{2,4}/g, 'נסיעות'), 70).replace(/^[\s·,-]+|[\s·,-]+$/g, '');
const okUrl = u => (/^\/next\/[a-z0-9-]+\.html(?:[?#][A-Za-z0-9=&_-]*)?$/.test(String(u || '')) ? String(u) : '');

export async function readFeed(env) { const r = pj(await env.RATE.get(KEY).catch(() => null) || 'null'); return Array.isArray(r && r.ev) ? r.ev.filter(e => e && Number(e.n) > 0) : []; }

/* → { ok, n } · { ok:false, why }. Never throws. */
export async function emit(env, e, { now = Date.now() } = {}) {
  try {
    if (!env || !env.RATE || !e) return { ok: false, why: 'no-kv' };
    const kind = KINDS.includes(e.kind) ? e.kind : '', id = clean(e.id, 80);
    const to = e.for === 'all' || e.for === 'leads' ? e.for : normEmail(e.for);
    if (!kind || !id || !to) return { ok: false, why: 'bad-event' };
    const ev = await readFeed(env);
    if (ev.some(x => x.id === id)) return { ok: false, why: 'seen' };
    const n = Math.max(now, ...ev.map(x => Number(x.n) + 1));
    const row = { n, id, ts: now, kind, for: to, title: clean(e.title, 60), body: clean(e.body, 120), url: okUrl(e.url) };
    const amount = clean(e.amount, 12).replace(/[^\d.]/g, ''); if (amount) row.amount = amount;
    await env.RATE.put(KEY, JSON.stringify({ ev: [...ev, row].slice(-MAX) }));
    return { ok: true, n };
  } catch { return { ok: false, why: 'error' }; }
}

/* ── the three hooks (each one is called from the place the thing really happens) ── */
export const taskAssigned = (env, it, opt) => (!it || !it.assignee || normEmail(it.assignee) === normEmail(it.opener) ? Promise.resolve({ ok: false, why: 'own-task' })
  : emit(env, { kind: 'task', id: 'task:' + it.id, for: it.assignee, title: 'משימה חדשה בשבילך', body: it.title, url: '' }, opt));
export const leadNew = (env, itemId, name, extra, opt) => { const i = String(itemId || '').replace(/\D/g, '');
  return !i ? Promise.resolve({ ok: false, why: 'no-item' }) : emit(env, { kind: 'lead', id: 'lead:m' + i, for: 'leads', title: 'ליד חדש', body: [clean(name, 40), clean(extra, 40)].filter(Boolean).join(' · '), url: '/next/leads.html#lead=m' + i }, opt); };
export const saleClosed = (env, { ref, name, what, sum, upgrade = false } = {}, opt) => (!ref ? Promise.resolve({ ok: false, why: 'no-ref' })
  : emit(env, { kind: upgrade ? 'upgrade' : 'sale', id: (upgrade ? 'upgrade:' : 'sale:') + clean(ref, 60), for: 'all', title: upgrade ? 'שדרוג נרכש' : 'מכירה נסגרה',
    body: [firstName(name), noMoney(what)].filter(Boolean).join(' · '), url: '', amount: sum }, opt));

/* what one person gets: after the cursor, not older than 15 minutes, hers only; the amount only for the owner */
export function pick(ev, { email, cursor, leads = false, owner = false, now = Date.now() }) {
  return ev.filter(e => Number(e.n) > cursor && now - Number(e.ts || 0) < FRESH_MS && (e.for === 'all' || e.for === email || (e.for === 'leads' && leads)))
    .slice(-PER_POLL).map(e => { const o = { id: e.id, n: e.n, ts: e.ts, kind: e.kind, title: e.title, body: e.body, url: e.url || '' }; if (owner && e.amount) o.amount = e.amount; return o; });
}

/* d: { okJson, deny, isAdmin } (+ for tests: getUser, rolesOf, accessOf, now) */
export async function handleStaffFeed(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!d.isAdmin(env, b.admin_key)) return d.deny(403, 'bad-admin-key', origin);
  if (!env.RATE) return d.deny(503, 'kv-not-bound', origin);
  const email = normEmail(request.headers.get('x-ishur-user') || '');
  if (!email) return d.okJson({ ok: true, signed_in: false, cursor: 0, events: [] }, origin);
  const now = d.now || Date.now();
  const ev = await readFeed(env);
  const end = ev.length ? Math.max(...ev.map(e => Number(e.n))) : 0;
  const cur = Number(b.cursor);
  /* no cursor, or one from another ring (ahead of its end): only say where the end is */
  if (!(cur > 0) || cur > end) return d.okJson({ ok: true, signed_in: true, cursor: end || now, events: [] }, origin);
  const cand = ev.filter(e => Number(e.n) > cur && now - Number(e.ts || 0) < FRESH_MS);
  if (!cand.length) return d.okJson({ ok: true, signed_in: true, cursor: end, events: [] }, origin);
  /* the person is looked up only when something waits (a quiet poll is one KV read) */
  const user = await (d.getUser || getUser)(env, email).catch(() => null);
  if (user && user.active === false) return d.okJson({ ok: true, signed_in: false, cursor: end, events: [] }, origin);
  let leads = false, owner = false;
  if (cand.some(e => e.for === 'leads')) { try { leads = pagesFor(await (d.rolesOf || rolesOf)(env, user || email), user).includes('sales'); } catch {} }
  if (cand.some(e => e.amount)) { try { const acc = await (d.accessOf || accessOf)(request, env, b.admin_key); owner = !!(acc && acc.owner && acc.me && normEmail(acc.me.email) === email); } catch {} }
  return d.okJson({ ok: true, signed_in: true, cursor: end, events: pick(ev, { email, cursor: cur, leads, owner, now }) }, origin);
}
