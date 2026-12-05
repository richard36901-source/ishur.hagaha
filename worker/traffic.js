/* ============================================================================
   ishur.io · first-party traffic + funnel counter
   ----------------------------------------------------------------------------
   Richard (07/09): "כמה אנשים בלייב, כמה נכנסו היום, כמה מאז ומעולם, כמה
   חוזרים" — and he wants the same numbers written to the sheet and usable for
   decisions, by him and by me, without opening four different tools.

   Why our own counter and not GA4 or PostHog:
     · both are blocked for 10-25% of visitors, and PostHog says so itself on
       its own dashboard. A number that silently loses a quarter of the truth
       is not a number you steer a budget by.
     · "how many are on the site right now" needs a live store, and neither
       gives us one we can read from the Worker.
     · the sheet and the admin board must read the SAME counter, or the two
       will disagree and Richard will trust neither.
   PostHog stays for what it is genuinely better at: heatmaps, replays and
   per-user funnels. This file answers "how many", it does not replace it.

   Storage: plain KV, four shapes.
     t:live            {vid: epochSec}  pruned to LIVE_S, capped LIVE_MAX
     t:d:<YYYY-MM-DD>  the day's counters
     t:v:<vid>         a visitor we have seen before (365d) — new vs returning
     t:all             totals since the first ever hit

   Honest limit: the daily counter is a read-modify-write, so two hits landing
   in the same handful of milliseconds can lose one increment. At the traffic
   this business has (tens per hour, not thousands) that is noise, and the
   alternative — a Durable Object per day — is a lot of machinery for it. If
   the site ever does thousands an hour, this is the thing to replace first.
   ========================================================================== */

const LIVE_S = 300;      // "on the site now" = seen in the last 5 minutes
const LIVE_MAX = 300;    // hard cap so one bot cannot inflate the live map
const DAY_TTL = 400 * 86400;
const VID_TTL = 365 * 86400;

/* Israel's calendar day, so "today" on the board means today in Israel. */
function ilDay(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(now);
}

/* 05/12 (Richard: "גם לפי שעה"): the hour of the day in Israel, 0-23, summer and winter alike. A funnel step keeps it
   as the key's metadata, so the list that counts the day's steps also says at which hours they happened. */
export function ilHour(now = new Date()) {
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hourCycle: 'h23' }).format(now));
  return Number.isInteger(h) && h >= 0 && h <= 23 ? h : 0;
}
/* the keys of one day's step → 24 counts, or null when no key carries an hour (the days from before the hour was kept) */
export function hoursOf(keys) {
  const out = new Array(24).fill(0); let any = false;
  for (const k of keys || []) { const h = k && k.metadata ? Number(k.metadata.h) : NaN; if (Number.isInteger(h) && h >= 0 && h <= 23) { out[h]++; any = true; } }
  return any ? out : null;
}

function emptyDay() {
  return {
    views: 0,           // page views
    visitors: 0,        // distinct visitors
    fresh: 0,           // first time ever on the site
    returning: 0,       // seen before today or earlier
    pages: {},          // path → views
    src: {},            // utm_source (or 'direct') → visitors
    popup: 0,           // opened the order form (Richard, 09/09: the step between visit and lead)
    lead: 0,            // typed a valid phone into it
    pay: 0,             // reached a payment page
    purchase: 0,        // paid (written by the payment path, not the browser)
    seen: {},           // vid → 1, so a second view is not a second visitor
  };
}

async function readJson(env, key, fallback) {
  if (!env.RATE) return fallback;
  try {
    const raw = await env.RATE.get(key);
    if (!raw) return fallback;
    const o = JSON.parse(raw);
    return (o && typeof o === 'object') ? o : fallback;
  } catch { return fallback; }
}

/* ── the hot path ──────────────────────────────────────────────────────────
   One beacon per page view. Everything here is best-effort: a counter that
   throws must never break a page, so every failure is swallowed.           */
export async function recordHit(env, { vid, path, src, kind }) {
  if (!env.RATE || !vid) return { ok: false, why: 'no-kv-or-vid' };
  const day = ilDay();
  const nowS = Math.floor(Date.now() / 1000);
  const p = String(path || '/').slice(0, 80);
  const s = String(src || '').toLowerCase().slice(0, 40) || 'direct';

  /* live presence */
  const live = await readJson(env, 't:live', {});
  live[vid] = nowS;
  for (const k of Object.keys(live)) if (nowS - live[k] > LIVE_S) delete live[k];
  const keys = Object.keys(live);
  if (keys.length > LIVE_MAX) {
    keys.sort((a, b) => live[a] - live[b]);
    for (const k of keys.slice(0, keys.length - LIVE_MAX)) delete live[k];
  }
  await env.RATE.put('t:live', JSON.stringify(live), { expirationTtl: LIVE_S * 4 }).catch(() => {});

  /* returning or brand new — the visitor key is the only honest source */
  const seenBefore = await env.RATE.get('t:v:' + vid).catch(() => null);
  if (!seenBefore) {
    await env.RATE.put('t:v:' + vid, day, { expirationTtl: VID_TTL }).catch(() => {});
  }

  /* Funnel steps are one key per visitor per day, written blind. The day
     record below is read-modify-write, and two beacons inside a second
     (the form opening, then autofill putting a phone in it 800ms later)
     raced on it: the second write carried a stale copy and the first step
     vanished (09/09, seen on the first real click). A put has no race,
     and one key per visitor also makes the number mean people, not taps. */
  if (kind === 'pay' || kind === 'popup' || kind === 'lead') {
    await env.RATE.put(`t:e:${day}:${kind}:${vid}`, '1', { expirationTtl: DAY_TTL, metadata: { h: ilHour() } }).catch(() => {});
    return { ok: true };
  }

  /* the day */
  const d = Object.assign(emptyDay(), await readJson(env, 't:d:' + day, null) || {});
  {
    d.views++;
    d.pages[p] = (d.pages[p] || 0) + 1;
    if (!d.seen[vid]) {
      d.seen[vid] = 1;
      d.visitors++;
      if (seenBefore) d.returning++; else d.fresh++;
      d.src[s] = (d.src[s] || 0) + 1;
    }
  }
  await env.RATE.put('t:d:' + day, JSON.stringify(d), { expirationTtl: DAY_TTL }).catch(() => {});

  /* all time */
  const all = await readJson(env, 't:all', { views: 0, visitors: 0, since: day });
  {
    all.views++;
    if (!seenBefore) all.visitors++;
    if (!all.since) all.since = day;
    await env.RATE.put('t:all', JSON.stringify(all)).catch(() => {});
  }
  return { ok: true };
}

/* Purchases are counted by the Worker at the moment the money lands, never by
   the browser: thanks.html can be closed, blocked, or reloaded twice, and the
   funnel's last step is the one that must be exactly right. */
export async function recordPurchase(env, ref) {
  if (!env.RATE) return;
  const day = ilDay();
  /* its own key per payment. The day record is read-modify-written by every
     page hit, and a purchase landing in the same second was overwritten and
     lost (גל's, 10/09: the funnel showed 0). */
  await env.RATE.put(`t:e:${day}:purchase:${String(ref || Date.now())}`, '1', { expirationTtl: DAY_TTL }).catch(() => {});
}

/* ── the board ─────────────────────────────────────────────────────────────
   Everything the admin page needs in one call: live, a row per day, the
   totals, and the funnel with its two conversion rates already computed —
   the percentage is the number Richard actually decides on, so it should not
   be re-derived differently in two places.                                  */
export async function trafficReport(env, days = 14) {
  const n = Math.min(Math.max(Number(days) || 14, 1), 90);
  const nowS = Math.floor(Date.now() / 1000);
  const live = await readJson(env, 't:live', {});
  const liveNow = Object.values(live).filter(t => nowS - t <= LIVE_S).length;

  const rows = [];
  for (let i = n - 1; i >= 0; i--) {
    const day = ilDay(new Date(Date.now() - i * 86400e3));
    const d = await readJson(env, 't:d:' + day, null);
    let leadH = null;
    const stepCount = async (kind) => {
      if (!env.RATE || !env.RATE.list) return 0;
      const page = await env.RATE.list({ prefix: `t:e:${day}:${kind}:`, limit: 1000 }).catch(() => null);
      if (kind === 'lead' && page) leadH = hoursOf(page.keys);
      /* test payments (TEST-… refs) never count as real buyers (06/10) */
      return page ? page.keys.filter(k => !/:TEST-/i.test(k.name)).length : 0;
    };
    const [popupN, leadN, payN, purchaseN] = await Promise.all([stepCount('popup'), stepCount('lead'), stepCount('pay'), stepCount('purchase')]);
    rows.push({
      date: day,
      views: d ? d.views || 0 : 0,
      visitors: d ? d.visitors || 0 : 0,
      fresh: d ? d.fresh || 0 : 0,
      returning: d ? d.returning || 0 : 0,
      /* the per-visitor keys, plus whatever the old day record still holds
         from before 09/09 (pay was counted there until then) */
      popup: popupN + (d ? d.popup || 0 : 0),
      lead: leadN + (d ? d.lead || 0 : 0),
      pay: payN + (d ? d.pay || 0 : 0),
      purchase: purchaseN + (d ? d.purchase || 0 : 0),
      pages: d ? d.pages || {} : {},
      src: d ? d.src || {} : {},
      ...(leadH ? { lead_h: leadH } : {}),   /* 05/12: leads per hour of the day, only on days that have the hour */
    });
  }

  const sum = rows.reduce((a, r) => ({
    views: a.views + r.views, visitors: a.visitors + r.visitors,
    fresh: a.fresh + r.fresh, returning: a.returning + r.returning,
    popup: a.popup + r.popup, lead: a.lead + r.lead,
    pay: a.pay + r.pay, purchase: a.purchase + r.purchase,
  }), { views: 0, visitors: 0, fresh: 0, returning: 0, popup: 0, lead: 0, pay: 0, purchase: 0 });

  const pages = {}, src = {};
  for (const r of rows) {
    for (const [k, v] of Object.entries(r.pages)) pages[k] = (pages[k] || 0) + v;
    for (const [k, v] of Object.entries(r.src)) src[k] = (src[k] || 0) + v;
  }

  const all = await readJson(env, 't:all', { views: 0, visitors: 0, since: '' });
  const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);

  return {
    ok: true,
    live_now: liveNow,
    today: rows[rows.length - 1] || null,
    days: rows,
    window: sum,
    all_time: all,
    funnel: {
      visitors: sum.visitors,
      popup: sum.popup,
      lead: sum.lead,
      pay: sum.pay,
      purchase: sum.purchase,
      visit_to_pay: pct(sum.pay, sum.visitors),
      pay_to_purchase: pct(sum.purchase, sum.pay),
      visit_to_purchase: pct(sum.purchase, sum.visitors),
    },
    top_pages: Object.entries(pages).sort((a, b) => b[1] - a[1]).slice(0, 12),
    top_src: Object.entries(src).sort((a, b) => b[1] - a[1]).slice(0, 12),
    generated_at: new Date().toISOString(),
  };
}
