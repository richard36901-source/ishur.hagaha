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
import { PKG_PRICES, PLAN_HE } from './paylink.js';

export const MANUAL_PURCHASE = Symbol('manual-purchase');
export const MANUAL_PLANS = ['basic', 'pro', 'premium'];
export const MANUAL_ADDONS = ['design', 'hostesses', 'travel', 'extra_wave', 'calls', 'std', 'selfreg'];

export function manualPhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('00972')) d = d.slice(2);
  if (d.startsWith('0')) d = '972' + d.slice(1);
  return /^9725\d{8}$/.test(d) ? d : '';
}

export function validateManual(b) {
  b = b || {};
  const name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!name) return { ok: false, why: 'no-name' };
  const phone = manualPhone(b.phone);
  if (!phone) return { ok: false, why: 'bad-phone' };
  const records = Number(b.records);
  if (!PKG_PRICES[records]) return { ok: false, why: 'bad-records' };
  const plan = String(b.plan || '');
  if (!MANUAL_PLANS.includes(plan)) return { ok: false, why: 'bad-plan' };
  const a = b.addons || {};
  const hostesses = Math.max(0, Math.min(3, parseInt(a.hostesses, 10) || 0));
  const addons = { design: !!a.design, hostesses, travel: hostesses > 0 && !!a.travel, extra_wave: !!a.extra_wave, calls: !!a.calls, std: !!a.std, selfreg: !!a.selfreg };
  return { ok: true, v: { name, phone, records, plan, paid: b.paid === true, addons } };
}

export function manualFlat(v, ref) {
  const desc = `${v.records} מוזמנים ${PLAN_HE[v.plan]}` + (v.addons.hostesses ? ` + ${v.addons.hostesses} דיילות` : '') + ' · נפתח ידנית';
  const flat = {
    asmachta: ref, payerPhone: v.phone, fullName: v.name, paymentSum: '0', sum: '0',
    paymentDesc: desc, paymentType: v.paid ? 'ידני · שולם (ביט/מזומן)' : 'ידני · לא שולם',
    _simulated: true, _manual: true,
  };
  flat[MANUAL_PURCHASE] = { plan: v.plan, records: v.records, design: v.addons.design, hostesses: v.addons.hostesses,
    travel: v.addons.travel, extra_wave: v.addons.extra_wave, calls: v.addons.calls, sum: 0 };
  return flat;
}

/* d: { runPayment(flat) → Response, log?(row), now?() , uuid?() } */
export async function createManualClient(env, body, d) {
  const val = validateManual(body);
  if (!val.ok) return { status: 400, ok: false, why: val.why };
  if (!env.RATE) return { status: 503, ok: false, why: 'no-kv' };
  const v = val.v;
  const now = d.now ? d.now() : Date.now();
  const ref = 'MANUAL-' + String(d.uuid ? d.uuid() : crypto.randomUUID()).replace(/-/g, '').slice(0, 12);
  const res = await d.runPayment(manualFlat(v, ref));
  const text = res ? await res.text().catch(() => '') : '';
  const token = String((await env.RATE.get('grow:' + ref).catch(() => null)) || '');
  if (!res || res.status !== 200 || !/^[0-9a-f-]{36}$/.test(token)) return { status: 502, ok: false, why: 'pipeline-failed', detail: text.slice(0, 120), ref };
  const at = new Date(now).toISOString(), TTL = { expirationTtl: 400 * 86400 };
  if (v.addons.std) await env.RATE.put('std:' + token, JSON.stringify({ on: true, date: '', ref, at }), TTL);
  if (v.addons.selfreg) await env.RATE.put('selfregpaid:' + token, JSON.stringify({ at, ref }), TTL);
  await env.RATE.put('manual:' + token, JSON.stringify({ paid: v.paid, by: String(body.by || 'admin').slice(0, 30), at, ref, records: v.records, plan: v.plan, addons: v.addons }), TTL);
  if (d.log) await d.log({ area: 'לקוחות', action: 'לקוח נפתח ידנית (ללא תשלום במערכת)', ok: true, phone: v.phone, token, ref,
    detail: `${v.records} ${PLAN_HE[v.plan]} · ${v.paid ? 'שולם מחוץ למערכת' : 'לא שולם'} · ${Object.keys(v.addons).filter(k => v.addons[k]).join(', ') || 'בלי תוספות'}` }).catch(() => {});
  return { status: 200, ok: true, token, ref, paid: v.paid, board: 'https://ishur.io/dashboard.html?t=' + token, upload: 'https://ishur.io/upload.html?t=' + token };
}
