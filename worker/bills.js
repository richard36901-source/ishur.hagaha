/* ============================================================================
   ishur.io · bills.js · what ishur has used and not paid yet (30/11/2026)
   ----------------------------------------------------------------------------
   Richard 30/11: "I want to see somewhere the bill that I collect but didn't pay yet: WhatsApp for all
   accounts (Shir and Noa), calls (Shir and Noa), other things I consume and then pay for (not the basic
   recurring), the ads spend not paid yet, how much I paid vs income, what I need to pay soon and when.
   If there's a problem, make it red."

     GET /api/ops/bills[?fresh=1]   (admin, through handleOps in ops.js)  → buildBills()

   READ-ONLY towards every vendor: only GET reads (Graph, Telnyx via buildBalances). Nothing is written
   anywhere except the page's own cache (KV RATE bills:cache, 45 min).

   Composed from what already exists, never a second reader of the same thing:
     · buildBalances (ops.js)       Telnyx balance, Meta WhatsApp pricing_analytics per WABA, Cloudflare
                                    requests, Retell/Anthropic manual balances (bal:manual:<vendor>)
     · buildCallCosts (ops-calls)   calls this month from the audit log: Retell ₪ (real) + Telnyx (estimate,
                                    only when TELNYX_ILS_PER_MIN / TELNYX_USD_PER_MIN is set), split by kind
     · shircost:<day>               Retell usage per day, USD cents (both agents) → burn rate
     · wacost:<day> / wastat:<day>  WhatsApp fallback when Graph can't be read (one key per day, no split)
     · vexp:<YYYY-MM>               real vendor charges (Make's receipt scan) → "paid this month", last top-up
     · buildIncomeDays (ops-money)  income per day → income this month
     · Meta Graph, ad account       balance (owed), amount_spent, spend_cap, status; extra reads fail soft

   Every row: { source, as_of, estimated, error } — a number nobody can read is null and shown "אין נתון".
   §1 pure (test/bills.test.mjs) · §2 I/O
   ========================================================================== */
import { buildBalances, META_AD_ACCOUNT } from './ops.js';
import { buildCallCosts } from './ops-calls.js';
import { buildIncomeDays, SHALEV_CAMPAIGN, VAT_RATE } from './ops-money.js';
import { loadVexp, loadShare, rowIls, chargeLabel, isCallVendor } from './vendorexp.js';

export const USD_ILS = 3.7;                      /* the one flat rate the money pages use */
export const CACHE_KEY = 'bills:cache';
export const CACHE_MS = 45 * 60e3;
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const nn = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const jp = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };

/* How each usage vendor is paid. Not readable from any API → a table here; dates derived from it are הערכה. */
export const PAY_TERMS = {
  meta_wa:    { he: 'וואטסאפ (מטא)', method: 'postpaid', method_he: 'כרטיס אשראי · מטא מחייבת על השימוש בדיעבד (חודשי)', due_rule: 'next_month_1' },
  meta_ads:   { he: 'מודעות מטא', method: 'postpaid', method_he: 'כרטיס אשראי · חיוב כשמגיעים לסף החיוב או בתחילת החודש', due_rule: 'threshold_or_next_month_1' },
  retell:     { he: 'Retell (הקול של שיר ונועה)', method: 'prepaid', method_he: 'יתרה מראש (קרדיטים), נטענת בכרטיס', due_rule: 'run_out' },
  telnyx:     { he: 'Telnyx (קווי הטלפון)', method: 'prepaid', method_he: 'יתרה מראש, נטענת בכרטיס', due_rule: 'run_out' },
  anthropic:  { he: 'Anthropic (בקרת שיחות)', method: 'prepaid', method_he: 'יתרה מראש (קרדיטים)', due_rule: 'run_out' },
  cloudflare: { he: 'Cloudflare (שימוש מעבר לחבילה)', method: 'postpaid', method_he: 'כרטיס אשראי · חשבון חודשי', due_rule: 'next_month_1' },
  make:       { he: 'Make (קרדיטים נוספים)', method: 'on_purchase', method_he: 'נגבה בכרטיס ברגע הקנייה', due_rule: 'none' },
};
/* Workers Paid: 10M requests in the plan, $0.30 per extra million (Cloudflare's price list) */
export const CF_INCLUDED = 10_000_000, CF_USD_PER_M = 0.3;

export const nextMonthFirst = (today) => { const [y, m] = today.split('-').map(Number); return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`; };
export const addDays = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
export const monthOf = (iso) => String(iso || '').slice(0, 7);
const ilDayOf = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(ts));

/* average per day over the last `days` full days before today (today is partial). null when nothing is known. */
export function burnPerDay(byDay, today, days = 14) {
  if (!byDay) return null;
  let sum = 0, seen = 0;
  for (let i = 1; i <= days; i++) { const d = addDays(today, -i); if (byDay[d] != null) { sum += Number(byDay[d]) || 0; seen++; } }
  return seen ? r2(sum / days) : null;
}
/* prepaid: days until the balance is gone at the current burn (both in the same currency) */
export function daysLeft(balance, perDay) {
  if (balance == null || perDay == null) return null;
  if (balance <= 0) return 0;
  if (perDay <= 0) return null;
  return Math.floor(balance / perDay);
}

/* ── WhatsApp ── Graph pricing_analytics per WABA when it was read; else the per-day KV (no split) */
export function waSection({ metaWa = null, wacost = {}, wastat = {}, today, asOf }) {
  const month = monthOf(today), due = nextMonthFirst(today);
  const base = { vendor: 'meta_wa', he: PAY_TERMS.meta_wa.he, method_he: PAY_TERMS.meta_wa.method_he, period: month, due, due_estimated: true };
  const per = (metaWa && metaWa.extra && metaWa.extra.wabas) || [];
  const pick = (name) => per.find((w) => w.name === name) || null;
  const graphOk = per.some((w) => !w.error);
  if (graphOk) {
    const acct = (name, he) => { const w = pick(name); if (!w || w.error) return { key: name, he, usd: null, ils: null, error: (w && w.error) || 'אין טוקן לחשבון הזה' };
      return { key: name, he, waba: w.waba, usd: r2(w.spend_mtd), ils: r2(w.spend_mtd * USD_ILS), volume: w.volume ?? null }; };
    const accounts = [acct('guests', 'שיר · אורחים'), acct('client', 'נועה · 4499 לקוחות ולידים')];
    const known = accounts.filter((a) => a.ils != null);
    const partial = known.length < accounts.length;
    return { ...base, source: 'Meta Graph · pricing_analytics לכל WABA', as_of: (metaWa && metaWa.checked_at) || asOf, estimated: false,
      native: { amount: r2(known.reduce((t, a) => t + a.usd, 0)), currency: 'USD' }, ils: r2(known.reduce((t, a) => t + a.ils, 0)), partial, accounts,
      error: partial ? 'חלק מהחשבונות לא נקראו' : '' };
  }
  /* fallback: wacost (₪ from the message log, rebuilt nightly) or wastat (template count × $0.0053) */
  let ils = 0, days = 0, est = false;
  const all = new Set([...Object.keys(wacost || {}), ...Object.keys(wastat || {})].map((k) => k.replace(/^(wacost|wastat):/, '')));
  for (const d of all) {
    if (monthOf(d) !== month) continue;
    const c = (wacost || {})[d] ?? (wacost || {})['wacost:' + d];
    if (c != null) { ils += Number(c) || 0; days++; continue; }
    const st = jp((wastat || {})[d] ?? (wastat || {})['wastat:' + d]) || {};
    ils += (Number(st.tmpl) || 0) * 0.0053 * USD_ILS; est = true; days++;
  }
  const why = (metaWa && (metaWa.error || (per.find((w) => w.error) || {}).error)) || 'Graph לא נקרא';
  if (!days) return { ...base, source: 'אין מקור', as_of: asOf, estimated: false, native: null, ils: null, accounts: splitUnknown(), error: 'אין נתון: ' + why };
  return { ...base, source: est ? 'wastat (מספר תבניות × $0.0053) + wacost' : 'wacost (לוג ההודעות)', as_of: asOf, estimated: true,
    native: { amount: r2(ils), currency: 'ILS' }, ils: r2(ils), accounts: splitUnknown(), error: 'מטא לא נקראה (' + String(why).slice(0, 80) + '), הסכום מהלוג שלנו והחלוקה שיר/נועה לא ידועה' };
}
const splitUnknown = () => [{ key: 'guests', he: 'שיר · אורחים', ils: null, error: 'אין נתון לחלוקה' }, { key: 'client', he: 'נועה · 4499 לקוחות ולידים', ils: null, error: 'אין נתון לחלוקה' }];

/* ── calls ── this month by who placed the call. rollup = callCostRollup(); by_event keys: tok8 (Shir, guests), lead, inbound, rep */
export function callsSection({ rollup = null, today, asOf, rollupError = '' }) {
  const month = monthOf(today);
  if (!rollup) return { vendor: 'calls', he: 'שיחות', period: month, source: 'audit kind call', as_of: asOf, estimated: false, groups: [], total: null, error: 'אין נתון: ' + (rollupError || 'יומן השיחות לא נקרא') };
  const g = { shir: blank('שיר · שיחות לאורחים'), noa: blank('נועה · שיחות ללידים'), inbound: blank('שיחות נכנסות'), rep: blank('נציגות · שיחות מוקלטות') };
  for (const e of rollup.by_event || []) {
    const k = e.key === 'lead' ? 'noa' : e.key === 'inbound' ? 'inbound' : e.key === 'rep' ? 'rep' : 'shir';
    const x = g[k]; x.calls += e.calls || 0; x.minutes += e.minutes || 0; x.retell_ils = r2(x.retell_ils + (e.retell || 0));
    /* the rollup keeps Telnyx null without a rate, but a rep's call carries Telnyx's own reported cost, inside `total` */
    const tel = e.telnyx != null ? e.telnyx : (k === 'rep' ? r2((e.total || 0) - (e.retell || 0)) : null);
    if (tel == null) x.telnyx_ils = null; else if (x.telnyx_ils !== null) x.telnyx_ils = r2((x.telnyx_ils || 0) + tel);
  }
  const rateKnown = rollup.telnyx_rate_per_min != null;
  const groups = Object.entries(g).map(([key, x]) => ({ key, ...x, telnyx_ils: x.calls ? x.telnyx_ils : 0, total_ils: r2(x.retell_ils + (x.telnyx_ils || 0)), telnyx_estimated: rateKnown && key !== 'rep' }));
  return { vendor: 'calls', he: 'שיחות', period: month, source: 'יומן השיחות (Retell ₪ אמיתי לכל שיחה' + (rateKnown ? '; Telnyx לפי דקות × תעריף = הערכה)' : '; Telnyx: אין תעריף מוגדר)'), as_of: asOf,
    estimated: rateKnown || !!rollup.partial, partial: !!rollup.partial, missing_days: rollup.missing_days || [], groups,
    total: { retell_ils: r2(groups.reduce((t, x) => t + x.retell_ils, 0)), telnyx_ils: groups.some((x) => x.telnyx_ils == null) ? null : r2(groups.reduce((t, x) => t + (x.telnyx_ils || 0), 0)), calls: groups.reduce((t, x) => t + x.calls, 0) },
    error: rateKnown ? '' : 'עלות Telnyx לשיחה: אין נתון (TELNYX_ILS_PER_MIN לא מוגדר)', note: 'שיר מול נועה לפי הסוכן שחייג (נועה = לידים). שיחות נכנסות ונציגות בשורה נפרדת.' };
}
function blank(he) { return { he, calls: 0, minutes: 0, retell_ils: 0, telnyx_ils: undefined }; }

/* ── prepaid vendors ── balance, burn, days left, next top-up. A top-up is already paid: usage after it is not owed. */
export function prepaidRow(vendor, { bal = null, burnPerDayNative = null, burnSource = '', lastTopup = null, today, asOf, lowThreshold = null }) {
  const t = PAY_TERMS[vendor];
  const base = { vendor, he: t.he, method: 'prepaid', method_he: t.method_he, last_payment: lastTopup, as_of: asOf, has_api: vendor === 'telnyx' };
  if (!bal || bal.amount == null) {
    return { ...base, balance: null, currency: (bal && bal.currency) || 'USD', source: bal ? (bal.source === 'manual' ? 'הוזן ידנית' : 'API') : 'אין מקור', estimated: false,
      burn_per_day: burnPerDayNative, burn_source: burnSource, days_left: null, due: null, due_estimated: true,
      error: 'אין נתון: ' + (vendor === 'retell' ? 'ל-Retell אין API של יתרה, ולא הוזנה יתרה ידנית' : vendor === 'anthropic' ? 'היתרה לא קיימת ב-API, ולא הוזנה ידנית' : ((bal && (bal.error || (bal.extra && bal.extra.why))) || 'לא נקרא')) };
  }
  const manual = bal.source === 'manual';
  let balance = nn(bal.amount), estimated = false, note = '';
  /* a manual balance gets older every day: take off the usage since it was typed in */
  if (manual && bal.used_since != null) { balance = r2(balance - bal.used_since); estimated = true; note = 'יתרה שהוזנה ידנית ב-' + String(bal.checked_at || '').slice(0, 10) + ' פחות השימוש מאז'; }
  const left = daysLeft(balance, burnPerDayNative);
  const runOut = left == null ? null : addDays(today, left);
  return { ...base, balance, currency: bal.currency || 'USD', balance_ils: r2(balance * (String(bal.currency || 'USD').toUpperCase() === 'ILS' ? 1 : USD_ILS)), source: manual ? 'הוזן ידנית (bal:manual)' : 'API של הספק', checked_at: bal.checked_at || null,
    estimated, note, burn_per_day: burnPerDayNative, burn_source: burnSource, days_left: left, due: runOut, due_estimated: true, low_threshold: lowThreshold, error: bal.error || '' };
}

/* ── Meta ads ── account = Graph ad account object (minor units already divided) */
export function adsSection({ account = null, accountError = '', failedCharge = null, threshold = null, monthSpend = null, shalevSpend = null, lastCharge = null, funding = '', today, asOf }) {
  const base = { vendor: 'meta_ads', he: PAY_TERMS.meta_ads.he, account: META_AD_ACCOUNT, method: 'postpaid', method_he: funding ? 'כרטיס/אמצעי: ' + funding : PAY_TERMS.meta_ads.method_he, as_of: asOf, shalev_campaign: SHALEV_CAMPAIGN };
  if (!account) return { ...base, owed: null, error: 'אין נתון: ' + (accountError || 'חשבון המודעות לא נקרא'), source: 'Meta Graph', estimated: false, due: null, status_ok: null, month_spend: monthSpend, shalev_spend: shalevSpend, last_payment: lastCharge };
  const owed = nn(account.balance), status = Number(account.account_status);
  const near = threshold != null && owed != null && owed >= threshold * 0.8;
  return { ...base, source: 'Meta Graph · ad account', estimated: false, currency: account.currency || 'ILS', owed, owed_ils: owed, amount_spent_total: nn(account.amount_spent), spend_cap: nn(account.spend_cap),
    account_status: status, status_ok: status === 1, disable_reason: account.disable_reason ?? null, is_prepay: account.is_prepay_account ?? null,
    failed_charge: failedCharge, threshold, near_threshold: near, month_spend: monthSpend, shalev_spend: shalevSpend, last_payment: lastCharge,
    due: near ? today : nextMonthFirst(today), due_estimated: true,
    due_he: threshold != null ? `כשהיתרה מגיעה לסף ₪${threshold} או ב-${nextMonthFirst(today).split('-').reverse().join('/')}, המוקדם מביניהם` : 'בתחילת החודש הבא או כשמגיעים לסף (הסף לא נקרא)',
    error: '' };
}
export const ADS_STATUS_HE = { 1: 'פעיל', 2: 'מושבת', 3: 'חוב לא שולם', 7: 'בבדיקת סיכון', 8: 'ממתין להסדר תשלום', 9: 'בתקופת חסד', 100: 'ממתין לסגירה', 101: 'סגור', 201: 'כל פעיל', 202: 'כל סגור' };

/* ── Cloudflare usage over the plan (the $5 plan itself is a fixed subscription, not shown) ── */
export function cloudflareRow({ cf = null, today, asOf }) {
  const base = { vendor: 'cloudflare', he: PAY_TERMS.cloudflare.he, method_he: PAY_TERMS.cloudflare.method_he, period: monthOf(today), due: nextMonthFirst(today), due_estimated: true, as_of: asOf };
  if (!cf || cf.amount == null || cf.error || cf.currency !== 'requests_mtd') return { ...base, usd: null, ils: null, source: 'Cloudflare GraphQL', estimated: false, error: 'אין נתון: ' + ((cf && (cf.error || (cf.extra && cf.extra.why))) || (cf && cf.amount != null ? 'יש רק ערך ידני, לא שימוש שנקרא' : 'לא נקרא')) };
  const req = Number(cf.amount) || 0, over = Math.max(0, req - CF_INCLUDED), usd = r2(over / 1e6 * CF_USD_PER_M);
  return { ...base, requests_mtd: req, included: CF_INCLUDED, usd, ils: r2(usd * USD_ILS), source: 'Cloudflare GraphQL (בקשות לוורקר החודש) × מחירון', estimated: true, checked_at: cf.checked_at,
    error: '', note: 'רק בקשות לוורקר; KV ואחסון לא נספרים כאן' };
}

/* ── what was paid this month: the real charges ledger (vexp), usage vendors and subscriptions both, labelled ── */
export function paidThisMonth(rows, share) {
  const out = (rows || []).map((r) => ({ day: r.day, vendor: r.vendor, label: chargeLabel(r), amount: r.amount, currency: r.currency, ils: rowIls(r, share), usage: isCallVendor(r.vendor) || /extra|קרדיט|usage|prepaid/i.test(String(r.desc || '')), ref: r.ref }))
    .filter((r) => r.ils > 0).sort((a, b) => a.day.localeCompare(b.day));
  return { rows: out, ils: r2(out.reduce((t, r) => t + r.ils, 0)), usage_ils: r2(out.filter((r) => r.usage).reduce((t, r) => t + r.ils, 0)) };
}
export function lastTopup(rowsByMonth, vendor, share) {
  const all = Object.values(rowsByMonth || {}).flat().filter((r) => r.vendor === vendor).sort((a, b) => b.day.localeCompare(a.day));
  return all[0] ? { day: all[0].day, amount: all[0].amount, currency: all[0].currency, ils: rowIls(all[0], share), source: 'vexp (קבלות)' } : null;
}
export function incomeMonth(income, today) {
  const m = monthOf(today); let gross = 0, n = 0;
  for (const [d, v] of Object.entries(income || {})) if (monthOf(d) === m) { gross += Number(v.revenue) || 0; n += Number(v.payments) || 0; }
  return { gross: r2(gross), ex_vat: r2(gross - gross * VAT_RATE / (1 + VAT_RATE)), payments: n };
}

/* ── the next 30 days: postpaid accruals on their due day + prepaid top-ups when they run out inside the window ── */
export function upcoming({ wa, ads, cf, prepaid = [], today }) {
  const end = addDays(today, 30), out = [];
  if (wa) out.push({ vendor: 'meta_wa', he: wa.he, ils: wa.ils, due: wa.due, estimated: true, why: 'השימוש של החודש עד היום (ימשיך לגדול עד סוף החודש)' });
  if (ads) out.push({ vendor: 'meta_ads', he: ads.he, ils: ads.owed_ils ?? null, due: ads.due, estimated: true, why: 'היתרה שמטא עוד לא גבתה' });
  if (cf && (cf.ils == null || cf.ils > 0)) out.push({ vendor: 'cloudflare', he: cf.he, ils: cf.ils, due: cf.due, estimated: true, why: 'שימוש מעבר לחבילה' });
  for (const p of prepaid) {
    if (p.due && p.due <= end) out.push({ vendor: p.vendor, he: p.he, ils: p.last_payment ? p.last_payment.ils : null, due: p.due, estimated: true, why: 'היתרה צפויה להיגמר · סכום = הטעינה האחרונה' });
  }
  const known = out.filter((x) => x.ils != null);
  return { until: end, rows: out.sort((a, b) => String(a.due || '9').localeCompare(String(b.due || '9'))), ils: r2(known.reduce((t, x) => t + x.ils, 0)), missing: out.length - known.length };
}

/* ── red flags ── */
export function redFlags({ wa, calls, ads, cf, prepaid = [], billing = {}, today, upcomingRows = [] }) {
  const f = [];
  const add = (vendor, he) => f.push({ level: 'red', vendor, he });
  if (ads) {
    if (ads.owed == null) add('meta_ads', 'מודעות: ' + ads.error);
    if (ads.failed_charge) add('meta_ads', `מטא לא הצליחה לגבות ב-${ads.failed_charge.day} (${ads.failed_charge.type}) — לבדוק אמצעי תשלום`);
    if (ads.owed != null && !ads.status_ok) add('meta_ads', `חשבון המודעות לא פעיל: ${ADS_STATUS_HE[ads.account_status] || ads.account_status}${ads.disable_reason ? ' (סיבה ' + ads.disable_reason + ')' : ''}`);
  }
  if (billing.client) add('meta_wa', 'נועה 4499: מטא מחזירה 131042 (בעיית תשלום) — שליחות מ-4499 נכשלות');
  if (billing.retell) add('retell', 'Retell: נגמרו הקרדיטים (שיחות נגמרות ב-credit_exhausted)');
  if (wa && wa.ils == null) add('meta_wa', 'וואטסאפ: ' + wa.error);
  if (calls && calls.total == null) add('calls', 'שיחות: ' + calls.error);
  if (cf && cf.ils == null) add('cloudflare', 'Cloudflare: ' + cf.error);
  for (const p of prepaid) {
    if (p.balance == null) { if (p.has_api) add(p.vendor, p.he + ': ' + p.error); continue; }   /* Retell/Anthropic have no balance API: "אין נתון" on the row, not a standing red */
    if (p.balance <= 0) add(p.vendor, p.he + ': היתרה נגמרה');
    else if (p.low_threshold != null && p.balance < p.low_threshold) add(p.vendor, `${p.he}: יתרה נמוכה (${p.balance} ${p.currency})`);
    else if (p.days_left != null && p.days_left <= 7) add(p.vendor, `${p.he}: היתרה תיגמר בעוד כ-${p.days_left} ימים (הערכה)`);
  }
  for (const u of upcomingRows) if (u.due && u.due < today) add(u.vendor, `${u.he}: מועד התשלום (${u.due}) עבר`);
  return f;
}

/* ══ §2 I/O ════════════════════════════════════════════════════════════════ */
async function graph(d, env, path) {
  if (!d.metaAds) return { ok: false, err: 'no metaAds' };
  const r = await d.metaAds(env, path, 'GET').catch((e) => ({ ok: false, data: { error: { message: String(e && e.message || e) } } }));
  if (!r) return { ok: false, err: 'אין META_ADS_TOKEN' };
  if (!r.ok || !r.data || r.data.error) return { ok: false, err: (r.data && r.data.error && r.data.error.message) || 'graph ' + r.status };
  return { ok: true, data: r.data };
}
/* Meta activities → the last successful charge (date only: the amount's unit is not documented, so it is not shown) and the
   latest failed/declined charge, if it is newer than the last success. Exact event types, never a loose /charge/ match. */
export const CHARGE_OK = 'ad_account_billing_charge';
export const CHARGE_BAD = /^ad_account_billing_(charge_failed|decline|chargeback)$/;
export function billingEvents(rows) {
  const by = (re) => (rows || []).filter((x) => re(String(x.event_type || ''))).sort((x, y) => String(y.event_time).localeCompare(String(x.event_time)))[0] || null;
  const ok = by((t) => t === CHARGE_OK), bad = by((t) => CHARGE_BAD.test(t));
  const lastCharge = ok ? { day: ilDayOf(Date.parse(ok.event_time)), ils: null, source: 'Meta activities (תאריך בלבד)' } : null;
  const failedCharge = bad && (!ok || String(bad.event_time) > String(ok.event_time)) ? { day: ilDayOf(Date.parse(bad.event_time)), type: bad.event_type } : null;
  return { lastCharge, failedCharge };
}
export async function readAds(env, d, today) {
  const minor = (v) => (v == null || v === '' ? null : Number(v) / 100);
  const acct = await graph(d, env, `/${META_AD_ACCOUNT}?fields=balance,amount_spent,spend_cap,currency,account_status,disable_reason,is_prepay_account`);
  const tr = encodeURIComponent(JSON.stringify({ since: today.slice(0, 7) + '-01', until: today }));
  /* each extra read on its own: an unknown field must not blank the account row */
  const [fund, cyc, ins, act] = await Promise.all([
    graph(d, env, `/${META_AD_ACCOUNT}?fields=funding_source_details`),
    graph(d, env, `/${META_AD_ACCOUNT}/adspaymentcycle`),
    graph(d, env, `/${META_AD_ACCOUNT}/insights?level=campaign&fields=campaign_id,spend&time_range=${tr}&limit=200`),
    graph(d, env, `/${META_AD_ACCOUNT}/activities?fields=event_type,event_time&since=${Math.floor(Date.parse(addDays(today, -62) + 'T00:00:00Z') / 1000)}&limit=500`),
  ]);
  const a = acct.ok ? acct.data : null;
  const account = a ? { ...a, balance: minor(a.balance), amount_spent: minor(a.amount_spent), spend_cap: minor(a.spend_cap) } : null;
  const c0 = cyc.ok && cyc.data && Array.isArray(cyc.data.data) ? cyc.data.data[0] : null;
  const threshold = c0 && c0.threshold_amount != null ? minor(c0.threshold_amount) : null;
  let monthSpend = null, shalevSpend = null;
  if (ins.ok) { const rows = (ins.data && ins.data.data) || []; monthSpend = r2(rows.reduce((t, x) => t + (Number(x.spend) || 0), 0)); shalevSpend = r2(rows.filter((x) => String(x.campaign_id) === SHALEV_CAMPAIGN).reduce((t, x) => t + (Number(x.spend) || 0), 0)); }
  const { lastCharge, failedCharge } = act.ok ? billingEvents((act.data && act.data.data) || []) : { lastCharge: null, failedCharge: null };
  return { account, accountError: acct.ok ? '' : acct.err, failedCharge, threshold, thresholdError: cyc.ok ? '' : cyc.err, monthSpend, monthSpendError: ins.ok ? '' : ins.err, shalevSpend, lastCharge, lastChargeError: act.ok ? '' : act.err,
    funding: fund.ok && fund.data.funding_source_details ? String(fund.data.funding_source_details.display_string || '') : '' };
}

/* the month's calls, one audit read per day — but a day that is over by two days does not change any more, so its
   rollup is kept (KV billcalls:<day>) and read once. A cold month fills at most MAX_FILL past days per request and says
   partial (with the days still missing); today and yesterday are always read live. */
export const MAX_FILL = 8;
export function mergeRollups(list) {
  const by = {}; let rate = null;
  for (const r of list) { if (r.telnyx_rate_per_min != null) rate = r.telnyx_rate_per_min;
    for (const e of r.by_event || []) { const k = e.key === 'lead' || e.key === 'inbound' || e.key === 'rep' ? e.key : 'guest:' + e.key; const x = by[k] = by[k] || { key: e.key, calls: 0, minutes: 0, retell: 0, telnyx: 0, total: 0 };
      x.calls += e.calls || 0; x.minutes += e.minutes || 0; x.retell = r2(x.retell + (e.retell || 0)); x.total = r2(x.total + (e.total || 0)); x.telnyx = e.telnyx == null || x.telnyx == null ? null : r2(x.telnyx + e.telnyx); } }
  return { telnyx_rate_per_min: rate, by_event: Object.values(by) };
}
export async function monthCalls(env, d, calls, today, now) {
  const yday = addDays(today, -1), days = [];
  for (let x = today.slice(0, 8) + '01'; x <= today; x = addDays(x, 1)) days.push(x);
  const got = [], missing = []; let filled = 0;
  for (const day of days.slice().reverse()) {
    const live = day >= yday;
    if (!live && env.RATE) { const c = jp(await env.RATE.get('billcalls:' + day).catch(() => null)); if (c) { got.push(c); continue; } }
    if (!live && filled >= MAX_FILL) { missing.push(day); continue; }
    const r = await calls(env, d, { from: day, to: day }, now);
    const slim = { telnyx_rate_per_min: r.telnyx_rate_per_min ?? null, by_event: (r.by_event || []).map((e) => ({ key: e.key, calls: e.calls, minutes: e.minutes, retell: e.retell, telnyx: e.telnyx, total: e.total })) };
    got.push(slim);
    if (!live) { filled++; if (env.RATE) await env.RATE.put('billcalls:' + day, JSON.stringify(slim), { expirationTtl: 400 * 86400 }).catch(() => {}); }
  }
  return { ...mergeRollups(got), partial: missing.length > 0, missing_days: missing.sort() };
}

/* who may read it: the shared admin key (automation), or a signed-in person with the admin role (roles.js). Other
   signed-in roles (sales, staff) get 403: these are the owner's bills. */
export async function billsAllowed(env, request, rolesOf) {
  const who = request.headers.get('x-ishur-user');   /* set only by authGate (auth.js) */
  if (!who) return true;
  const roles = await rolesOf(env, who).catch(() => []);
  return roles.includes('admin');
}

export async function buildBills(env, d, { fresh = false, now = Date.now(), deps = {} } = {}) {
  if (!fresh && env.RATE) { const c = jp(await env.RATE.get(CACHE_KEY).catch(() => null)); if (c && now - Date.parse(c.at) < (c.calls && c.calls.partial ? 5 * 60e3 : CACHE_MS)) return { ...c, cached: true }; }   /* a half-filled calls month is retried after 5 min */
  const today = d.ilDate(new Date(now)), asOf = new Date(now).toISOString(), month = monthOf(today);
  const bal = deps.buildBalances || buildBalances, calls = deps.buildCallCosts || buildCallCosts, inc = deps.buildIncomeDays || buildIncomeDays;
  const kv = (p) => (d.kvPrefix ? d.kvPrefix(env, p).catch(() => ({})) : Promise.resolve({}));
  const prevMonths = [0, 1, 2].map((i) => { const [y, m] = month.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 - i, 1)); return t.toISOString().slice(0, 7); });
  const [B, R, wacost, wastat, shircost, vx, share, ads, billClient, billRetell, income] = await Promise.all([
    bal(env, d, {}).catch((e) => ({ vendors: [], error: String(e && e.message || e) })),
    monthCalls(env, d, calls, today, now).then((x) => ({ r: x })).catch((e) => ({ err: String(e && e.message || e) })),
    kv('wacost:'), kv('wastat:'), kv('shircost:'),
    loadVexp(env, prevMonths), loadShare(env),
    readAds(env, d, today).catch((e) => ({ account: null, accountError: String(e && e.message || e) })),
    env.RATE ? env.RATE.get('billingalert:client').catch(() => null) : null,
    env.RATE ? env.RATE.get('billretell').catch(() => null) : null,
    (async () => { const raw = d.snapshotCached ? await d.snapshotCached(env).catch(() => null) : null; return inc(env, d, { raw }); })().catch((e) => ({ error: String(e && e.message || e) })),
  ]);
  const V = Object.fromEntries(((B && B.vendors) || []).map((v) => [v.vendor, v]));
  const strip = (o, p) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k.replace(p, ''), v]));
  const wa = waSection({ metaWa: V.meta_wa || null, wacost: strip(wacost, /^wacost:/), wastat: strip(wastat, /^wastat:/), today, asOf });
  const callSec = callsSection({ rollup: R.r || null, rollupError: R.err, today, asOf });
  /* Retell burn: shircost (USD cents/day) → USD/day. A manual balance loses the usage since it was typed. */
  const sc = strip(shircost, /^shircost:/); const scUsd = Object.fromEntries(Object.entries(sc).map(([k, v]) => [k, (Number(v) || 0) / 100]));
  const retellBal = V.retell ? { ...V.retell } : null;
  if (retellBal && retellBal.amount != null && retellBal.checked_at) { const from = ilDayOf(Date.parse(retellBal.checked_at)); retellBal.used_since = r2(Object.entries(scUsd).filter(([k]) => k > from && k <= today).reduce((t, [, v]) => t + v, 0)); }
  /* Telnyx burn: calls rollup has Telnyx only with a rate; else top-ups over 90 days / 90 */
  let tBurn = null, tBurnSrc = '';
  const telTop = Object.values(vx).flat().filter((r) => r.vendor === 'telnyx');
  if (R.r && R.r.telnyx_rate_per_min != null) { const days = Math.max(1, Number(today.slice(8, 10)) - 1); const t = (R.r.by_day || []).filter((x) => x.day < today).reduce((s, x) => s + (x.telnyx || 0), 0); tBurn = r2(t / USD_ILS / days); tBurnSrc = 'דקות × תעריף, החודש'; }
  else if (telTop.length) { tBurn = r2(telTop.reduce((s, r) => s + rowIls(r, share) / USD_ILS, 0) / 90); tBurnSrc = 'טעינות 3 חודשים / 90'; }
  const prepaid = [
    prepaidRow('telnyx', { bal: V.telnyx || null, burnPerDayNative: tBurn, burnSource: tBurnSrc, lastTopup: lastTopup(vx, 'telnyx', share), today, asOf, lowThreshold: V.telnyx ? V.telnyx.low_threshold : null }),
    prepaidRow('retell', { bal: retellBal, burnPerDayNative: burnPerDay(scUsd, today), burnSource: 'shircost 14 יום', lastTopup: lastTopup(vx, 'retell', share), today, asOf, lowThreshold: V.retell ? V.retell.low_threshold : null }),
    prepaidRow('anthropic', { bal: V.anthropic || null, burnPerDayNative: null, burnSource: 'לא נמדד', lastTopup: lastTopup(vx, 'anthropic', share), today, asOf, lowThreshold: V.anthropic ? V.anthropic.low_threshold : null }),
  ];
  const adsSec = adsSection({ ...ads, today, asOf });
  const cf = cloudflareRow({ cf: V.cloudflare || null, today, asOf });
  const paid = paidThisMonth(vx[month] || [], share);
  const makeExtra = paid.rows.filter((r) => r.vendor === 'make' && r.usage);
  const up = upcoming({ wa, ads: adsSec, cf, prepaid, today });
  const flags = redFlags({ wa, calls: callSec, ads: adsSec, cf, prepaid, billing: { client: !!billClient, retell: !!billRetell }, today, upcomingRows: up.rows });
  if (income && income.error) flags.push({ level: 'red', vendor: 'income', he: 'הכנסות החודש: אין נתון (' + String(income.error).slice(0, 80) + ')' });
  const out = { ok: true, at: asOf, today, month, usd_ils: USD_ILS,
    whatsapp: wa, calls: callSec, prepaid, ads: { ...adsSec, errors: { threshold: ads.thresholdError || '', month_spend: ads.monthSpendError || '', last_payment: ads.lastChargeError || '' } }, cloudflare: cf,
    make: { he: PAY_TERMS.make.he, method_he: PAY_TERMS.make.method_he, rows: makeExtra, ils: r2(makeExtra.reduce((t, r) => t + r.ils, 0)), source: 'vexp (קבלות)', note: 'נגבה ברגע הקנייה, אין חוב פתוח' },
    totals: { paid: { ...paid, source: 'vexp (קבלות מהתיבה, Make) · תשלומים למטא לא נמצאים כאן', meta_ads_last: adsSec.last_payment || null },
      income: income && !income.error ? { ...incomeMonth(income.income, today), source: 'תשלומי Grow + גיליון (buildIncomeDays)', truncated: !!income.truncated } : { gross: null, error: 'אין נתון' },
      upcoming: up },
    flags, sources_error: B && B.error ? B.error : '' };
  if (env.RATE) await env.RATE.put(CACHE_KEY, JSON.stringify(out), { expirationTtl: Math.ceil(CACHE_MS / 1000) + 60 }).catch(() => {});
  return { ...out, cached: false };
}
