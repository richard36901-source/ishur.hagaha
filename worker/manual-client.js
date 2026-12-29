/* ============================================================================
   07/12/2026 Richard: "יצירת לקוח רק לי ולשלו" — a client opened by hand from the
   clients screen (paid in Bit, or a gift), with any package and any add-on, free.
   POST /api/admin/manual-client {admin_key, name, phone, paid, records, plan, addons:{…}}
   It runs the SAME pipeline a Grow payment runs (processGrowPayment), with:
     · ref MANUAL-<12 hex>, sum 0
     · _simulated: no Grow/Morning invoice, no Meta purchase, no sale feed, no monday "won"
     · _manual: the CRM lead is not tagged "בדיקה"
     · the package and add-ons ride on a Symbol (MANUAL_PURCHASE), so no payload that
       arrives from outside (Grow IPN JSON) can ever carry them
   Nothing is sent to the client: the payment pipeline sends no WhatsApp (07/09 rule);
   the popup shows the board link and Richard sends it himself.
   Afterwards: Save the Date (std:<token>) and self-registration messages (selfregpaid:<token>)
   switched on, and manual:<token> {paid, by, at, addons} remembers that it was opened by hand.
   ============================================================================ */
import { PKG_PRICES, pkgPricesAt, PLAN_HE, HOSTESS_PRICE, DESIGN_PRICE, RATES } from './paylink.js';
import { STD_PRICE } from './std.js';

/* 07/12 Richard v2: how it was paid, the package sum, an invoice yes/no, each add-on free or paid, and the total paid.
   The total is the event's sum (paymentSum), so the profit table shows the real money. */
export const MANUAL_METHODS = { bit: 'ביט', paybox: 'פייבוקס', cash: 'מזומן', transfer: 'העברה', none: 'ללא תשלום' };
/* the catalog value of each add-on for a new event of <records> (worker/index.js items{} with n = records; paylink.js) */
/* 07/12 v3 Richard: "נסיעות דיילת" in this popup is a flat ₪250 (the hostess-package travel logic in index.js is unchanged) */
export const TRAVEL_FLAT = 250;
export function manualAddonPrices(records, hostesses) {
  const n = Number(records) || 0, up = Math.ceil;
  return { design: DESIGN_PRICE, hostesses: HOSTESS_PRICE[hostesses] || 0,
    travel: hostesses ? TRAVEL_FLAT : 0, extra_wave: up(RATES.msg * n + RATES.base), calls: up(RATES.call * n + RATES.base),
    std: STD_PRICE, selfreg: up(RATES.msg * n * 3 + RATES.base) };
}
/* 07/12 v3: the prefill of "סכום ששולם": the package catalog price (unless ללא תשלום) + every add-on marked בתשלום */
export function manualCatalogTotal(records, plan, method, addons, addonPaid, hostessOnly) {
  if (method === 'none') return 0;
  const a = addons || {}, pp = addonPaid || {}, hv = Math.max(0, Math.min(3, parseInt(a.hostesses, 10) || 0));
  const prices = manualAddonPrices(records, hv);
  let sum = hostessOnly ? 0 : (pkgPricesAt()[records] && pkgPricesAt()[records][plan]) || 0;   /* 29/12: the list in force now */
  for (const k of MANUAL_ADDONS) { const on = k === 'hostesses' ? hv > 0 : k === 'travel' ? hv > 0 && !!a.travel : !!a[k]; if (on && pp[k] === true) sum += prices[k] || 0; }
  return Math.round(sum * 100) / 100;
}
function money(x) { if (x === '' || x == null || !/^\s*₪?\s*[\d,]+(\.\d+)?\s*$/.test(String(x))) return NaN; const n = Number(String(x).replace(/[^\d.]/g, '')); return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : NaN; }

export const MANUAL_PURCHASE = Symbol('manual-purchase');
export const MANUAL_PLANS = ['basic', 'pro', 'premium'];
export const MANUAL_ADDONS = ['design', 'hostesses', 'travel', 'extra_wave', 'calls', 'std', 'selfreg'];

export function manualPhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('00972')) d = d.slice(2);
  if (d.startsWith('0')) d = '972' + d.slice(1);
  return /^9725\d{8}$/.test(d) ? d : '';
}

/* 07/12 v3: "סכום החבילה ששולם" is gone (an old browser may still send pkg_sum: ignored). opts.manager: only a manager may ask for an invoice. */
export function validateManual(b, opts = {}) {
  b = b || {};
  const name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!name) return { ok: false, why: 'no-name' };
  const phone = manualPhone(b.phone);
  if (!phone) return { ok: false, why: 'bad-phone' };
  const records = Number(b.records);
  if (!PKG_PRICES[records]) return { ok: false, why: 'bad-records' };
  /* 09/12 Richard "רק דיילות": hostesses at the event and nothing else. No RSVP messages, no calls, no send add-ons. */
  const hostess_only = b.hostess_only === true;
  const plan = hostess_only ? 'basic' : String(b.plan || '');
  if (!MANUAL_PLANS.includes(plan)) return { ok: false, why: 'bad-plan' };
  const a = b.addons || {};
  const hostesses = Math.max(0, Math.min(3, parseInt(a.hostesses, 10) || 0));
  if (hostess_only && !hostesses) return { ok: false, why: 'no-hostesses' };
  const addons = hostess_only ? { design: false, hostesses, travel: !!a.travel, extra_wave: false, calls: false, std: false, selfreg: false }
    : { design: !!a.design, hostesses, travel: hostesses > 0 && !!a.travel, extra_wave: !!a.extra_wave, calls: !!a.calls, std: !!a.std, selfreg: !!a.selfreg };
  const method = String(b.method || '');
  if (!MANUAL_METHODS[method]) return { ok: false, why: 'no-method' };
  const total = money(b.total);
  if (!isFinite(total)) return { ok: false, why: 'no-total' };
  const prices = manualAddonPrices(records, hostesses), pp = b.addon_paid || {}, addon_pay = {};
  for (const k of Object.keys(addons)) if (addons[k]) addon_pay[k] = { paid: method !== 'none' && pp[k] === true, value: prices[k] || 0 };
  const invoice = opts.manager !== false && b.invoice === true && method !== 'none' && total > 0;
  /* 07/12 "הפוך ללקוח": what the lead already knows rides along (never required) */
  const occasion = String(b.occasion || '').replace(/[<>]/g, '').trim().slice(0, 40);
  const event_date = /^\d{4}-\d{2}-\d{2}$/.test(String(b.event_date || '')) ? String(b.event_date) : '';
  const lead_id = /^m?\d{1,15}$/.test(String(b.lead_id || '')) ? String(b.lead_id) : '';
  return { ok: true, v: { name, phone, records, plan, paid: method !== 'none', method, total, invoice, addons, addon_pay, occasion, event_date, lead_id, hostess_only } };
}

export function manualFlat(v, ref) {
  const desc = (v.hostess_only ? `דיילות בלבד · ${v.addons.hostesses} דיילות · רשימה עד ${v.records}` : `${v.records} מוזמנים ${PLAN_HE[v.plan]}` + (v.addons.hostesses ? ` + ${v.addons.hostesses} דיילות` : '')) + ' · נפתח ידנית';
  const flat = {
    asmachta: ref, payerPhone: v.phone, fullName: v.name, paymentSum: String(v.total), sum: String(v.total),
    paymentDesc: desc, paymentType: 'ידני · ' + MANUAL_METHODS[v.method],
    ...(v.occasion ? { occasion: v.occasion } : {}),
    _simulated: true, _manual: true, _manualInvoice: !!v.invoice,
  };
  flat[MANUAL_PURCHASE] = { plan: v.plan, records: v.records, design: v.addons.design, hostesses: v.addons.hostesses,
    travel: v.addons.travel, extra_wave: v.addons.extra_wave, calls: v.addons.calls, sum: v.total, ...(v.occasion ? { occasion: v.occasion } : {}), ...(v.event_date ? { event_date: v.event_date } : {}) };
  return flat;
}

/* d: { runPayment(flat) → Response, log?(row), now?() , uuid?() } */
/* 07/12 v3: d.manager (bool, from the server's role check) · d.user (the signed-in email, never from the body) ·
   d.invoiceTask(env, {token,name,total,method,by}) when a non-manager saves a paid client (no Morning call then) */
export async function createManualClient(env, body, d) {
  const manager = d.manager !== false;
  const val = validateManual(body, { manager });
  if (!val.ok) return { status: 400, ok: false, why: val.why };
  if (!env.RATE) return { status: 503, ok: false, why: 'no-kv' };
  const v = val.v;
  const now = d.now ? d.now() : Date.now();
  const ref = 'MANUAL-' + String(d.uuid ? d.uuid() : crypto.randomUUID()).replace(/-/g, '').slice(0, 12);
  const res = await d.runPayment(manualFlat(v, ref));
  const text = res ? await res.text().catch(() => '') : '';
  const inv = v.invoice ? await env.RATE.get('invoice:' + (String((await env.RATE.get('grow:' + ref).catch(() => null)) || ''))).catch(() => null) : null;
  const token = String((await env.RATE.get('grow:' + ref).catch(() => null)) || '');
  if (!res || res.status !== 200 || !/^[0-9a-f-]{36}$/.test(token)) return { status: 502, ok: false, why: 'pipeline-failed', detail: text.slice(0, 120), ref };
  const at = new Date(now).toISOString(), TTL = { expirationTtl: 400 * 86400 };
  if (v.hostess_only) await env.RATE.put('hostonly:' + token, JSON.stringify({ at, ref, by: String(d.user || 'admin').slice(0, 60), hostesses: v.addons.hostesses }));   /* no expiry: it never becomes a sending event by itself */
  if (v.addons.std) await env.RATE.put('std:' + token, JSON.stringify({ on: true, date: '', ref, at }), TTL);
  if (v.addons.selfreg) await env.RATE.put('selfregpaid:' + token, JSON.stringify({ at, ref }), TTL);
  await env.RATE.put('manual:' + token, JSON.stringify({ paid: v.paid, method: v.method, total: v.total, invoice: v.invoice, addon_pay: v.addon_pay, by: String(d.user || 'admin').slice(0, 60), at, ref, records: v.records, plan: v.plan, addons: v.addons, ...(v.hostess_only ? { hostess_only: true } : {}), ...(v.lead_id ? { lead_id: v.lead_id } : {}), ...(v.occasion ? { occasion: v.occasion } : {}), ...(v.event_date ? { event_date: v.event_date } : {}) }), TTL);
  let task = null;
  /* AUT-1236 (2): a manual client who really paid (bit / paybox / cash / transfer) is a purchase for Meta too. A gift ("ללא תשלום"),
     a zero sum and a test phone are not reported (d.reportPurchase refuses tests itself). */
  let meta = null;
  if (v.paid && v.method !== 'none' && v.total > 0 && d.reportPurchase) meta = await d.reportPurchase(env, { phone: v.phone, value: v.total, ref }).catch(() => null);
  if (!manager && v.paid && v.total > 0 && d.invoiceTask) task = await d.invoiceTask(env, { token, name: v.name, total: v.total, method: v.method, by: d.user || '' }).catch(() => null);
  if (d.log) await d.log({ area: 'לקוחות', action: 'לקוח נפתח ידנית (ללא תשלום במערכת)', ok: true, phone: v.phone, token, ref,
    detail: `${v.hostess_only ? 'דיילות בלבד · ' : ''}${v.records} ${PLAN_HE[v.plan]} · ${MANUAL_METHODS[v.method]} ₪${v.total}${v.invoice ? ' · חשבונית' : ''} · ${Object.keys(v.addons).filter(k => v.addons[k]).join(', ') || 'בלי תוספות'}` }).catch(() => {});
  const out = { status: 200, ok: true, token, ref, ...(v.hostess_only ? { hostess_only: true } : {}), paid: v.paid, method: v.method, total: v.total, board: 'https://ishur.io/dashboard.html?t=' + token, upload: 'https://ishur.io/upload.html?t=' + token };
  if (manager) { out.invoice = v.invoice; out.invoice_made = !!inv; } else out.invoice_task = !!(task && task.id);
  return out;
}

/* 07/12 "הפוך ללקוח": a paid event with the same phone and the same event (the date when both know it, else the event type,
   else the phone alone) → the existing client, so the screen warns and offers to open it. rows = the events sheet values. */
export function findDuplicateClient(rows, phone, { event_date = '', occasion = '' } = {}) {
  const p = manualPhone(phone); if (!p) return null;
  for (const ev of rows || []) {
    const token = String((ev || [])[1] || '').trim();
    if (!token || String(ev[7] || '').trim() !== 'כן' || String(ev[27] || '').trim() === 'כן') continue;
    if (manualPhone(ev[3]) !== p && manualPhone(ev[46]) !== p) continue;
    const d = String(ev[6] || '').trim().slice(0, 10), o = String(ev[5] || '').trim();
    if (event_date && /^\d{4}-\d{2}-\d{2}$/.test(d) && d !== event_date) continue;
    if (!event_date && occasion && o && o !== occasion) continue;
    return { token, name: String(ev[2] || '').trim(), date: d, board: 'https://ishur.io/dashboard.html?t=' + token };
  }
  return null;
}
