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
     · smscost:<day>                22/12 the SMS to guests WhatsApp could not reach (sms-fallback.js), USD cents per
                                    day, paid from the Telnyx balance → its own row in expense_mix + the Telnyx burn
     · vexp:<YYYY-MM>               real vendor charges (Make's receipt scan) → "paid this month", last top-up
     · buildIncomeDays (ops-money)  income per day → income this month
     · Meta Graph, ad account       balance (owed), amount_spent, spend_cap, status; extra reads fail soft
     · crew.js people + monthOf     05/12 staff pay of the month (reps, hostesses): hours, earned, planned. Owner only:
                                    buildBills({seesStaff}) takes it out for anyone else (viewFor), cache included
     · fixedcosts + vexp            05/12 expense_mix (one ₪ per category) and by_month (six months of real receipts)

   Every row: { source, as_of, estimated, error } — a number nobody can read is null and shown "אין נתון".
   §1 pure (test/bills.test.mjs) · §2 I/O
   ========================================================================== */
import { buildBalances, META_AD_ACCOUNT } from './ops.js';
import { buildCallCosts } from './ops-calls.js';
import { buildIncomeDays, SHALEV_CAMPAIGN, VAT_RATE, normFixed, fixedForMonth, FIXED_DEFAULTS } from './ops-money.js';
import { loadVexp, loadShare, rowIls, chargeLabel, isCallVendor, monthFixedItems } from './vendorexp.js';

import { NO_FX, FX_FALLBACK, fxOf, fxInfo } from './fx.js';   /* 22/12 a USD amount is priced by the Bank of Israel rate of its day */
export const USD_ILS = FX_FALLBACK;              /* only the labelled fallback of fx.js: nothing here multiplies by it */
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
export function waSection({ metaWa = null, wacost = {}, wastat = {}, today, asOf, fx = NO_FX }) {
  const month = monthOf(today), due = nextMonthFirst(today);
  const base = { vendor: 'meta_wa', he: PAY_TERMS.meta_wa.he, method_he: PAY_TERMS.meta_wa.method_he, period: month, due, due_estimated: true };
  const per = (metaWa && metaWa.extra && metaWa.extra.wabas) || [];
  const pick = (name) => per.find((w) => w.name === name) || null;
  const graphOk = per.some((w) => !w.error);
  if (graphOk) {
    const acct = (name, he) => { const w = pick(name); if (!w || w.error) return { key: name, he, usd: null, ils: null, error: (w && w.error) || 'אין טוקן לחשבון הזה' };
      return { key: name, he, waba: w.waba, usd: r2(w.spend_mtd), ils: r2(fx.ils(w.spend_mtd, today)), volume: w.volume ?? null }; };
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
    if (c != null) { ils += fx.unbake(c, d); days++; continue; }   /* written in ₪ at the old flat rate */
    const st = jp((wastat || {})[d] ?? (wastat || {})['wastat:' + d]) || {};
    ils += fx.ils((Number(st.tmpl) || 0) * 0.0053, d); est = true; days++;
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
/* 22/12 the month's SMS: smscost:<day> (USD cents) → {usd, ils, by_day}. Pure. */
export function smsSection({ smscost = {}, month, asOf, provider = 'telnyx', fx = NO_FX }) {
  const tm = provider === 'textme';
  const by = Object.entries(smscost || {}).map(([k, v]) => [k.replace(/^smscost:/, ''), (Number(v) || 0) / 100]).filter(([d, v]) => d.slice(0, 7) === month && v > 0).sort();
  const usd = r2(by.reduce((t, [, v]) => t + v, 0));
  return { vendor: 'sms', he: tm ? 'SMS לאורחים (TextMe)' : 'SMS לאורחים (Telnyx)', period: month, usd, ils: fx.fallback ? r2(usd * fx.rate(month + '-01')) : r2(by.reduce((t, [day, v]) => t + fx.ils(v, day), 0)), by_day: by.map(([day, v]) => ({ day, usd: r2(v), ils: r2(fx.ils(v, day)), fx: fx.rate(day) })),
    source: tm ? 'smscost (מספר ההודעות × התעריף של החבילה ב-TextMe)' : 'smscost (המחיר ש-Telnyx החזירה לכל הודעה, או מספר החלקים × התעריף)', as_of: asOf, estimated: tm, note: tm ? 'חבילה נפרדת ב-TextMe, לא נוגעת ביתרת Telnyx' : 'יורד מאותה יתרה של קווי הטלפון ב-Telnyx' };
}
function blank(he) { return { he, calls: 0, minutes: 0, retell_ils: 0, telnyx_ils: undefined }; }

/* ── prepaid vendors ── balance, burn, days left, next top-up. A top-up is already paid: usage after it is not owed. */
export function prepaidRow(vendor, { bal = null, burnPerDayNative = null, burnSource = '', lastTopup = null, today, asOf, lowThreshold = null, fx = NO_FX }) {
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
  return { ...base, balance, currency: bal.currency || 'USD', balance_ils: r2(balance * (String(bal.currency || 'USD').toUpperCase() === 'ILS' ? 1 : fx.rate(today))), source: manual ? 'הוזן ידנית (bal:manual)' : 'API של הספק', checked_at: bal.checked_at || null,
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
export function cloudflareRow({ cf = null, today, asOf, fx = NO_FX }) {
  const base = { vendor: 'cloudflare', he: PAY_TERMS.cloudflare.he, method_he: PAY_TERMS.cloudflare.method_he, period: monthOf(today), due: nextMonthFirst(today), due_estimated: true, as_of: asOf };
  if (!cf || cf.amount == null || cf.error || cf.currency !== 'requests_mtd') return { ...base, usd: null, ils: null, source: 'Cloudflare GraphQL', estimated: false, error: 'אין נתון: ' + ((cf && (cf.error || (cf.extra && cf.extra.why))) || (cf && cf.amount != null ? 'יש רק ערך ידני, לא שימוש שנקרא' : 'לא נקרא')) };
  const req = Number(cf.amount) || 0, over = Math.max(0, req - CF_INCLUDED), usd = r2(over / 1e6 * CF_USD_PER_M);
  return { ...base, requests_mtd: req, included: CF_INCLUDED, usd, ils: r2(fx.ils(usd, today)), source: 'Cloudflare GraphQL (בקשות לוורקר החודש) × מחירון', estimated: true, checked_at: cf.checked_at,
    error: '', note: 'רק בקשות לוורקר; KV ואחסון לא נספרים כאן' };
}

/* ── what was paid this month: the real charges ledger (vexp), usage vendors and subscriptions both, labelled ── */
export function paidThisMonth(rows, share, fx = NO_FX) {
  const out = (rows || []).map((r) => ({ day: r.day, vendor: r.vendor, label: chargeLabel(r), amount: r.amount, currency: r.currency, ils: rowIls(r, share, fx), ...(String(r.currency).toUpperCase() === 'USD' ? { fx: fx.rate(r.day) } : {}), usage: isCallVendor(r.vendor) || /extra|קרדיט|usage|prepaid/i.test(String(r.desc || '')), ref: r.ref }))
    .filter((r) => r.ils > 0).sort((a, b) => a.day.localeCompare(b.day));
  return { rows: out, ils: r2(out.reduce((t, r) => t + r.ils, 0)), usage_ils: r2(out.filter((r) => r.usage).reduce((t, r) => t + r.ils, 0)) };
}
export function lastTopup(rowsByMonth, vendor, share, fx = NO_FX) {
  const all = Object.values(rowsByMonth || {}).flat().filter((r) => r.vendor === vendor).sort((a, b) => b.day.localeCompare(a.day));
  return all[0] ? { day: all[0].day, amount: all[0].amount, currency: all[0].currency, ils: rowIls(all[0], share, fx), source: 'vexp (קבלות)' } : null;
}
export function incomeMonth(income, today) {
  const m = monthOf(today); let gross = 0, n = 0;
  for (const [d, v] of Object.entries(income || {})) if (monthOf(d) === m) { gross += Number(v.revenue) || 0; n += Number(v.payments) || 0; }   /* v.revenue is net of refunds (ops-money incomeDays, 16/12) */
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

/* ── 05/12 staff (Richard: "to understand and analyse expenses, including staff: מוקדניות, דיילות") ──
   months = one crew.js monthOf(…, withPay) answer per worker: {role, name, hours, shifts, pay: earnings()}.
   A worker with work and no rate keeps her hours and gets earned null + missing_rate: no number is invented, and the
   role total says it is partial. No phone, no rate, no event (client) name leaves here. */
export const STAFF_HE = { rep: 'מוקדניות', hostess: 'דיילות' };
export function staffSection({ months = null, month = '', error = '' } = {}) {
  if (!months) return { month, roles: [], earned: null, planned: null, hours: null, partial: false, estimated: false, source: 'אין מקור', error: error || 'אין נתון על הצוות כרגע' };
  const roles = Object.keys(STAFF_HE).map((key) => {
    const people = months.filter((m) => m && m.role === key).map((m) => {
      const p = m.pay || {}, hours = r2(m.hours), shifts = Number(m.shifts) || 0, planned = r2(p.planned), worked = hours > 0 || shifts > 0;
      const missing = !!p.missing_rate || !m.pay;
      return { name: String(m.name || ''), hours, shifts, earned: missing ? null : r2(p.earned), planned: missing ? null : planned, missing_rate: missing, estimated: !!p.estimate, worked };
    }).filter((x) => x.worked || (x.planned || 0) > 0).map(({ worked, ...x }) => x).sort((a, b) => (b.earned || 0) - (a.earned || 0) || b.hours - a.hours || a.name.localeCompare(b.name, 'he'));
    const known = people.filter((x) => !x.missing_rate);
    return { key, he: STAFF_HE[key], people, earned: r2(known.reduce((t, x) => t + x.earned, 0)), planned: r2(known.reduce((t, x) => t + x.planned, 0)), hours: r2(people.reduce((t, x) => t + x.hours, 0)),
      shifts: people.reduce((t, x) => t + x.shifts, 0), missing_rate: people.length - known.length, estimated: people.some((x) => x.estimated) };
  });
  return { month, roles, earned: r2(roles.reduce((t, x) => t + x.earned, 0)), planned: r2(roles.reduce((t, x) => t + x.planned, 0)), hours: r2(roles.reduce((t, x) => t + x.hours, 0)),
    partial: roles.some((x) => x.missing_rate > 0), estimated: roles.some((x) => x.estimated), source: 'שעון המשמרות ותעריפי השכר שהוזנו', error: '' };
}

/* ── where the month's money goes: one ₪ number per category. A category nobody could read is null (never 0) and the
   total is then partial. Tools = the fixed rows with the real receipts in their place (vendorexp monthFixedItems), so
   Make / Cloudflare / monday are counted once. Calls = this month's usage, not the top-ups. Ads = spend, not the open debt. ── */
export function expenseMix({ wa = null, calls = null, ads = null, fixedItems = null, staff = null, month = '', sms = null } = {}) {
  const role = (k) => (staff && !staff.error ? (staff.roles || []).find((x) => x.key === k) || null : null);
  const callsIls = calls && calls.total ? r2(calls.total.retell_ils + (calls.total.telnyx_ils || 0)) : null;
  const fx = fixedItems || null, rep = role('rep'), host = role('hostess');
  const rows = [
    { key: 'whatsapp', he: 'וואטסאפ', ils: wa ? nn(wa.ils) : null, estimated: !!(wa && wa.estimated) },
    { key: 'calls', he: 'שיחות', ils: callsIls, estimated: !!(calls && calls.total && (calls.estimated || calls.total.telnyx_ils == null)) },
    /* 22/12: a row only in a month that has SMS spend */
    ...(sms && sms.ils > 0 ? [{ key: 'sms', he: sms.he || 'SMS לאורחים (Telnyx)', ils: r2(sms.ils), estimated: !!sms.estimated }] : []),
    { key: 'ads', he: 'מודעות מטא', ils: ads ? nn(ads.month_spend) : null, estimated: false },
    { key: 'tools', he: 'כלים קבועים (Make, Cloudflare, monday ועוד)', ils: fx ? r2(fx.reduce((t, x) => t + (Number(x.ils) || 0), 0)) : null, estimated: !!(fx && fx.some((x) => x.approx || x.unknown)) },
    { key: 'staff_rep', he: 'צוות · מוקדניות', ils: rep ? rep.earned : null, estimated: !!(rep && (rep.missing_rate > 0 || rep.estimated)), staff: true },
    { key: 'staff_hostess', he: 'צוות · דיילות', ils: host ? host.earned : null, estimated: !!(host && (host.missing_rate > 0 || host.estimated)), staff: true },
  ];
  return mixTotals({ month, rows });
}
const mixTotals = (m) => { const known = m.rows.filter((x) => x.ils != null); return { ...m, ils: r2(known.reduce((t, x) => t + x.ils, 0)), missing: m.rows.length - known.length, partial: known.length < m.rows.length, estimated: m.rows.some((x) => x.estimated) }; };

/* ── the last months of REAL vendor receipts (vexp), per category. Meta (ads, WhatsApp) is not billed by receipt to the
   inbox and staff pay is not a receipt, so neither is here: the page says so. ── */
export const lastMonths = (month, n) => Array.from({ length: n }, (_, i) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m - 1 - (n - 1 - i), 1)).toISOString().slice(0, 7); });
export function byMonth(vexp, share, months, fx = NO_FX) {
  const rows = (months || []).map((m) => {
    const v = { calls: 0, make: 0, tools: 0 };
    for (const r of (vexp || {})[m] || []) { const k = isCallVendor(r.vendor) ? 'calls' : r.vendor === 'make' ? 'make' : 'tools'; v[k] = r2(v[k] + rowIls(r, share, fx)); }
    return { month: m, label: m.slice(5) + '/' + m.slice(2, 4), v, ils: r2(v.calls + v.make + v.tools) };
  });
  return { months: rows, series: [{ k: 'calls', he: 'שיחות (טעינות Retell ו-Telnyx)' }, { k: 'make', he: 'Make' }, { k: 'tools', he: 'כלים אחרים' }], has_data: rows.some((x) => x.ils > 0), source: 'קבלות הספקים שהגיעו לתיבה', excludes_he: 'בלי מטא (מודעות ווואטסאפ) ובלי שכר הצוות' };
}

/* ── the month in short: income without VAT, every expense that is known, what is left, and the staff part ── */
export function monthSummary({ income = null, mix = null, staff = null } = {}) {
  const inc = income && income.gross != null ? nn(income.ex_vat) : null, exp = mix ? mix.ils : null;
  return { income_ex_vat: inc, expenses: exp, profit: inc == null || exp == null ? null : r2(inc - exp), staff: staff && !staff.error ? staff.earned : null, staff_planned: staff && !staff.error ? staff.planned : null,
    partial: !!(mix && mix.partial) || !!(staff && staff.partial), missing: mix ? mix.missing : 0, estimated: true };
}
/* what one viewer gets. Staff pay is the owner's (crew.js 'pay.all'): without it the staff section, the two staff rows of
   the mix and the staff part of every total are taken out, so no subtraction on the page gives the staff cost back. */
export function viewFor(out, seesStaff) {
  if (seesStaff || !out || !out.ok) return out;
  const { staff, ...rest } = out;
  const mix = out.expense_mix ? mixTotals({ month: out.expense_mix.month, rows: out.expense_mix.rows.filter((x) => !x.staff) }) : null;
  return { ...rest, staff_hidden: true, expense_mix: mix, totals: { ...out.totals, month: monthSummary({ income: out.totals && out.totals.income, mix, staff: null }) } };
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

/* the staff month through crew.js's own readers (the same numbers the staff screen shows). crew.js is loaded on demand. */
export async function readStaff(env, today, now) {
  if (!env.RATE) throw new Error('no kv');
  const C = await import('./crew.js');
  const month = monthOf(today), ctx = { today, nowHm: C.ilHm(now), now, cfg: C.normCfg(jp(await env.RATE.get('crewcfg').catch(() => null))) };
  const months = [];
  for (const p of await C.people(env)) months.push(await C.monthOf(env, p, month, ctx, true));   /* one after the other: ctx keeps the shared reads */
  return months;
}
/* the fixed rows of the month. Read-only: unlike loadFixed (ops-money) nothing is seeded into KV from here. */
export async function readFixed(env, month, fx = null) {
  const raw = env.RATE ? jp(await env.RATE.get('fixedcosts').catch(() => null)) : null;
  const legacy = env.RATE ? jp(await env.RATE.get('fixedcost:' + month).catch(() => null)) : null;
  return fixedForMonth((Array.isArray(raw) ? raw : FIXED_DEFAULTS(month)).map((x) => normFixed(x)), month, Array.isArray(legacy) ? legacy : [], fx).items;
}
/* may this request see staff pay? The shared admin key is the owner (crew.js whoIs); a signed-in person is asked there. */
export async function staffAllowed(env, request, key) {
  try {
    if (!request.headers.get('x-ishur-user')) return true;
    const acc = await (await import('./crew.js')).accessOf(request, env, key);
    return !!(acc && acc.pay);
  } catch { return false; }
}

export async function buildBills(env, d, { fresh = false, now = Date.now(), deps = {}, seesStaff = false } = {}) {
  if (!fresh && env.RATE) { const c = jp(await env.RATE.get(CACHE_KEY).catch(() => null)); if (c && c.expense_mix && now - Date.parse(c.at) < (c.calls && c.calls.partial ? 5 * 60e3 : CACHE_MS)) return viewFor({ ...c, cached: true }, seesStaff); }   /* a half-filled calls month is retried after 5 min */
  const today = d.ilDate(new Date(now)), asOf = new Date(now).toISOString(), month = monthOf(today);
  const bal = deps.buildBalances || buildBalances, calls = deps.buildCallCosts || buildCallCosts, inc = deps.buildIncomeDays || buildIncomeDays;
  const kv = (p) => (d.kvPrefix ? d.kvPrefix(env, p).catch(() => ({})) : Promise.resolve({}));
  const prevMonths = [0, 1, 2].map((i) => { const [y, m] = month.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 - i, 1)); return t.toISOString().slice(0, 7); });
  const hist = lastMonths(month, 6);   /* the chart's six months; the burn below still reads its own three */
  const fx = await fxOf(env, d, today);   /* 22/12: the Bank of Israel rate of each charge's day; the flat rate only as the labelled fallback */
  const [B, R, wacost, wastat, shircost, vx6, share, ads, billClient, billRetell, income, staffRead, fixedRec, smscost] = await Promise.all([
    bal(env, d, {}).catch((e) => ({ vendors: [], error: String(e && e.message || e) })),
    monthCalls(env, d, calls, today, now).then((x) => ({ r: x })).catch((e) => ({ err: String(e && e.message || e) })),
    kv('wacost:'), kv('wastat:'), kv('shircost:'),
    loadVexp(env, hist), loadShare(env),
    readAds(env, d, today).catch((e) => ({ account: null, accountError: String(e && e.message || e) })),
    env.RATE ? env.RATE.get('billingalert:client').catch(() => null) : null,
    env.RATE ? env.RATE.get('billretell').catch(() => null) : null,
    (async () => { const raw = d.snapshotCached ? await d.snapshotCached(env).catch(() => null) : null; return inc(env, d, { raw }); })().catch((e) => ({ error: String(e && e.message || e) })),
    (deps.readStaff || readStaff)(env, today, now).then((months) => ({ months })).catch(() => ({ months: null })),
    (deps.readFixed || readFixed)(env, month, fx).catch(() => null),
    kv('smscost:'),
  ]);
  const vx = Object.fromEntries(prevMonths.map((m) => [m, vx6[m] || []]));
  const V = Object.fromEntries(((B && B.vendors) || []).map((v) => [v.vendor, v]));
  const strip = (o, p) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k.replace(p, ''), v]));
  const wa = waSection({ metaWa: V.meta_wa || null, wacost: strip(wacost, /^wacost:/), wastat: strip(wastat, /^wastat:/), today, asOf, fx });
  const callSec = callsSection({ rollup: R.r || null, rollupError: R.err, today, asOf });
  /* Retell burn: shircost (USD cents/day) → USD/day. A manual balance loses the usage since it was typed. */
  const sc = strip(shircost, /^shircost:/); const scUsd = Object.fromEntries(Object.entries(sc).map(([k, v]) => [k, (Number(v) || 0) / 100]));
  const retellBal = V.retell ? { ...V.retell } : null;
  if (retellBal && retellBal.amount != null && retellBal.checked_at) { const from = ilDayOf(Date.parse(retellBal.checked_at)); retellBal.used_since = r2(Object.entries(scUsd).filter(([k]) => k > from && k <= today).reduce((t, [, v]) => t + v, 0)); }
  /* Telnyx burn: calls rollup has Telnyx only with a rate; else top-ups over 90 days / 90 */
  let tBurn = null, tBurnSrc = '';
  const telTop = Object.values(vx).flat().filter((r) => r.vendor === 'telnyx');
  if (R.r && R.r.telnyx_rate_per_min != null) { const days = Math.max(1, Number(today.slice(8, 10)) - 1); const t = (R.r.by_day || []).filter((x) => x.day < today).reduce((s, x) => s + (x.telnyx || 0), 0); tBurn = r2(t / fx.rate(today) / days); tBurnSrc = 'דקות × תעריף, החודש'; }
  else if (telTop.length) { tBurn = r2(telTop.reduce((s, r) => s + rowIls(r, share, fx) / fx.rate(r.day), 0) / 90); tBurnSrc = 'טעינות 3 חודשים / 90'; }
  /* 22/12: the SMS leave the same Telnyx balance as the calls */
  const smsTm = String(env.SMS_PROVIDER || '').toLowerCase() === 'textme';
  const smsSec = smsSection({ smscost, month, asOf, provider: smsTm ? 'textme' : 'telnyx', fx });
  const smsBurn = burnPerDay(Object.fromEntries(Object.entries(strip(smscost, /^smscost:/)).map(([k, v]) => [k, (Number(v) || 0) / 100])), today);
  if (smsBurn > 0 && !smsTm) { tBurn = r2((tBurn || 0) + smsBurn); tBurnSrc = (tBurnSrc ? tBurnSrc + ' + ' : '') + 'SMS 14 יום'; }
  const prepaid = [
    prepaidRow('telnyx', { bal: V.telnyx || null, burnPerDayNative: tBurn, burnSource: tBurnSrc, lastTopup: lastTopup(vx, 'telnyx', share, fx), today, asOf, lowThreshold: V.telnyx ? V.telnyx.low_threshold : null, fx }),
    prepaidRow('retell', { bal: retellBal, burnPerDayNative: burnPerDay(scUsd, today), burnSource: 'shircost 14 יום', lastTopup: lastTopup(vx, 'retell', share, fx), today, asOf, lowThreshold: V.retell ? V.retell.low_threshold : null, fx }),
    prepaidRow('anthropic', { bal: V.anthropic || null, burnPerDayNative: null, burnSource: 'לא נמדד', lastTopup: lastTopup(vx, 'anthropic', share, fx), today, asOf, lowThreshold: V.anthropic ? V.anthropic.low_threshold : null, fx }),
  ];
  const adsSec = adsSection({ ...ads, today, asOf });
  const cf = cloudflareRow({ cf: V.cloudflare || null, today, asOf, fx });
  const paid = paidThisMonth(vx[month] || [], share, fx);
  const makeExtra = paid.rows.filter((r) => r.vendor === 'make' && r.usage);
  const up = upcoming({ wa, ads: adsSec, cf, prepaid, today });
  const flags = redFlags({ wa, calls: callSec, ads: adsSec, cf, prepaid, billing: { client: !!billClient, retell: !!billRetell }, today, upcomingRows: up.rows });
  if (fx.fallback && !fx.none) flags.push({ level: 'red', vendor: 'fx', he: 'שער הדולר של בנק ישראל לא נקרא: הסכומים בשקלים מחושבים בשער חלופי ' + FX_FALLBACK + (fx.error ? ' (' + String(fx.error).slice(0, 80) + ')' : '') });
  if (income && income.error) flags.push({ level: 'red', vendor: 'income', he: 'הכנסות החודש: אין נתון (' + String(income.error).slice(0, 80) + ')' });
  const staff = staffSection({ months: staffRead.months, month });
  const mix = expenseMix({ wa, calls: callSec, ads: { month_spend: ads.monthSpend ?? null }, fixedItems: fixedRec ? monthFixedItems(fixedRec, vx[month] || [], share, fx) : null, staff, month, sms: smsSec });
  const incomeM = income && !income.error ? { ...incomeMonth(income.income, today), source: 'תשלומי Grow + גיליון (buildIncomeDays)', truncated: !!income.truncated } : { gross: null, error: 'אין נתון' };
  const fxi = fxInfo(fx, today);
  const out = { ok: true, at: asOf, today, month, usd_ils: fxi.usd_ils, fx: fxi,
    staff, expense_mix: mix, by_month: byMonth(vx6, share, hist, fx),
    whatsapp: wa, calls: callSec, sms: smsSec, prepaid, ads: { ...adsSec, errors: { threshold: ads.thresholdError || '', month_spend: ads.monthSpendError || '', last_payment: ads.lastChargeError || '' } }, cloudflare: cf,
    make: { he: PAY_TERMS.make.he, method_he: PAY_TERMS.make.method_he, rows: makeExtra, ils: r2(makeExtra.reduce((t, r) => t + r.ils, 0)), source: 'vexp (קבלות)', note: 'נגבה ברגע הקנייה, אין חוב פתוח' },
    totals: { paid: { ...paid, source: 'vexp (קבלות מהתיבה, Make) · תשלומים למטא לא נמצאים כאן', meta_ads_last: adsSec.last_payment || null },
      income: incomeM, month: monthSummary({ income: incomeM, mix, staff }),
      upcoming: up },
    flags, sources_error: B && B.error ? B.error : '' };
  if (env.RATE) await env.RATE.put(CACHE_KEY, JSON.stringify(out), { expirationTtl: Math.ceil(CACHE_MS / 1000) + 60 }).catch(() => {});
  return viewFor({ ...out, cached: false }, seesStaff);
}
